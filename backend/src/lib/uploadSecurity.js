'use strict';

const net = require('node:net');

const UPLOAD_POLICIES = Object.freeze({
  'image/jpeg': { mediaType: 'image', maxBytes: 10 * 1024 * 1024, signature: 'jpeg' },
  'image/png': { mediaType: 'image', maxBytes: 10 * 1024 * 1024, signature: 'png' },
  'image/webp': { mediaType: 'image', maxBytes: 10 * 1024 * 1024, signature: 'webp' },
  'video/mp4': { mediaType: 'video', maxBytes: 100 * 1024 * 1024, signature: 'mp4' },
  'video/webm': { mediaType: 'video', maxBytes: 100 * 1024 * 1024, signature: 'webm' },
  'application/pdf': { mediaType: 'document', maxBytes: 20 * 1024 * 1024, signature: 'pdf' },
});

function hasValidSignature(buffer, signature) {
  if (!Buffer.isBuffer(buffer)) return false;
  switch (signature) {
    case 'jpeg': return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'png': return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'webp': return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    case 'mp4': return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
    case 'webm': return buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    case 'pdf': return buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-';
    default: return false;
  }
}

function validateUpload(buffer, contentType, options = {}) {
  const policy = UPLOAD_POLICIES[contentType];
  if (!policy) return { valid: false, reason: 'unsupported_type', status: 415 };
  const maxBytes = options.maxBytes || policy.maxBytes;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > maxBytes) {
    return { valid: false, reason: 'invalid_size', status: 413 };
  }
  if (!hasValidSignature(buffer, policy.signature)) {
    return { valid: false, reason: 'signature_mismatch', status: 415 };
  }
  return { valid: true, policy };
}

function sanitizeFilename(value) {
  let filename = typeof value === 'string' ? value : 'learning-material';
  try { filename = decodeURIComponent(filename); } catch { filename = 'learning-material'; }
  filename = filename.replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop().replace(/^\.+$/, '').slice(0, 255);
  return filename || 'learning-material';
}

function scanBuffer(buffer, options = {}) {
  const host = options.host || process.env.CLAMAV_HOST;
  const port = Number(options.port || process.env.CLAMAV_PORT || 3310);
  const timeoutMs = Number(options.timeoutMs || process.env.CLAMAV_TIMEOUT_MS || 10000);
  if (!host) {
    if (process.env.NODE_ENV === 'production' && !options.allowUnscanned) {
      const error = new Error('File scanning is not configured; uploads are temporarily unavailable.');
      error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
      return Promise.reject(error);
    }
    return Promise.resolve({ scanned: false, reason: 'scanner_not_configured' });
  }
  if (!Buffer.isBuffer(buffer) || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 120000) {
    const error = new Error('File scanning configuration or input is invalid.');
    error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
    return Promise.reject(error);
  }

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const chunks = [];
    let settled = false;
    let timeout;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      socket.destroy();
      if (error) reject(error); else resolve(result);
    };
    timeout = setTimeout(() => {
      const error = new Error('The file scanning service timed out.');
      error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
      finish(error);
    }, timeoutMs);
    socket.on('error', () => {
      const error = new Error('The file scanning service is unavailable.');
      error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
      finish(error);
    });
    const handleResponse = () => {
      const response = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
      if (!response) return false;
      if (/\bOK$/.test(response)) {
        finish(null, { scanned: true, clean: true });
        return true;
      }
      if (/\bFOUND$/.test(response)) {
        const error = new Error('The uploaded file was identified as unsafe.');
        error.code = 'MALWARE_DETECTED';
        finish(error);
        return true;
      }
      if (/\bERROR$/.test(response)) {
        const error = new Error('The file scanning service could not inspect this file.');
        error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
        finish(error);
        return true;
      }
      return false;
    };
    socket.on('data', chunk => {
      if (chunks.reduce((total, item) => total + item.length, 0) + chunk.length > 4096) {
        const error = new Error('The file scanning service returned an invalid response.');
        error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
        return finish(error);
      }
      chunks.push(chunk);
      handleResponse();
    });
    socket.on('end', () => {
      if (!settled && !handleResponse()) {
        const error = new Error('The file scanning service closed without a valid scan result.');
        error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
        finish(error);
      }
    });
    socket.on('close', () => {
      if (!settled) {
        const error = new Error('The file scanning service disconnected before returning a result.');
        error.code = 'UPLOAD_SCANNER_UNAVAILABLE';
        finish(error);
      }
    });
    const writeWithBackpressure = async chunk => {
      if (socket.destroyed) throw new Error('Scanner connection closed during upload.');
      if (socket.write(chunk)) return;
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          socket.removeListener('drain', onDrain);
          socket.removeListener('error', onError);
          socket.removeListener('close', onClose);
        };
        const onDrain = () => { cleanup(); resolve(); };
        const onError = error => { cleanup(); reject(error); };
        const onClose = () => { cleanup(); reject(new Error('Scanner connection closed while waiting to write.')); };
        socket.once('drain', onDrain);
        socket.once('error', onError);
        socket.once('close', onClose);
      });
    };
    socket.on('connect', async () => {
      try {
        await writeWithBackpressure(Buffer.from('zINSTREAM\0'));
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
          const length = Buffer.allocUnsafe(4);
          length.writeUInt32BE(chunk.length, 0);
          await writeWithBackpressure(length);
          await writeWithBackpressure(chunk);
        }
        socket.end(Buffer.alloc(4));
      } catch (error) {
        const unavailable = new Error('The file scanning service is unavailable.');
        unavailable.code = 'UPLOAD_SCANNER_UNAVAILABLE';
        finish(unavailable);
      }
    });
  });
}

module.exports = { UPLOAD_POLICIES, validateUpload, sanitizeFilename, scanBuffer };
