'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { validateUpload, sanitizeFilename, scanBuffer } = require('../src/lib/uploadSecurity');

// Test double for ClamAV's INSTREAM protocol. It waits until it has parsed
// every length-prefixed chunk and the final zero-length terminator before
// returning a scan result, matching the real daemon's request framing.
function createClamAvMockServer(response) {
  return net.createServer(socket => {
    let pending = Buffer.alloc(0);
    let commandReceived = false;
    socket.on('data', data => {
      pending = Buffer.concat([pending, data]);
      if (!commandReceived) {
        const commandEnd = pending.indexOf(0);
        if (commandEnd === -1) return;
        const command = pending.subarray(0, commandEnd).toString('ascii');
        if (command !== 'zINSTREAM') return socket.destroy();
        pending = pending.subarray(commandEnd + 1);
        commandReceived = true;
      }
      while (pending.length >= 4) {
        const chunkLength = pending.readUInt32BE(0);
        if (chunkLength === 0) {
          socket.end(Buffer.from(response));
          return;
        }
        if (pending.length < 4 + chunkLength) return;
        pending = pending.subarray(4 + chunkLength);
      }
    });
  });
}

test('upload validation checks allowed formats, signatures and per-type size limits', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  assert.equal(validateUpload(jpeg, 'image/jpeg').valid, true);
  assert.equal(validateUpload(Buffer.from('not jpeg'), 'image/jpeg').reason, 'signature_mismatch');
  assert.equal(validateUpload(jpeg, 'image/svg+xml').status, 415);
  assert.equal(validateUpload(Buffer.alloc(10 * 1024 * 1024 + 1), 'image/jpeg').status, 413);
  assert.equal(validateUpload(Buffer.alloc(5 * 1024 * 1024 + 1, 0xff), 'image/jpeg', { maxBytes: 5 * 1024 * 1024 }).status, 413);
  assert.equal(validateUpload(Buffer.from('%PDF-1.7'), 'application/pdf').valid, true);
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
  const webp = Buffer.from('RIFF0000WEBP');
  const mp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0]);
  const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]);
  assert.equal(validateUpload(png, 'image/png').valid, true);
  assert.equal(validateUpload(webp, 'image/webp').valid, true);
  assert.equal(validateUpload(mp4, 'video/mp4').valid, true);
  assert.equal(validateUpload(webm, 'video/webm').valid, true);
  assert.equal(validateUpload(Buffer.alloc(0), 'image/jpeg').status, 413);
  assert.equal(validateUpload(Buffer.from('GIF89a'), 'image/jpeg').reason, 'signature_mismatch');
  assert.equal(validateUpload(Buffer.alloc(20 * 1024 * 1024 + 1), 'application/pdf').status, 413);
  assert.equal(validateUpload(Buffer.alloc(100 * 1024 * 1024 + 1), 'video/mp4').status, 413);
});

test('upload filenames cannot contain paths, control characters or unbounded data', () => {
  assert.equal(sanitizeFilename('..%2F..%2Freport.pdf'), 'report.pdf');
  assert.equal(sanitizeFilename('bad%0Aname.pdf'), 'badname.pdf');
  assert.equal(sanitizeFilename('bad%09name.pdf'), 'badname.pdf');
  assert.equal(sanitizeFilename('..%2F..'), 'learning-material');
  assert.equal(sanitizeFilename(''), 'learning-material');
  assert.equal(sanitizeFilename('a'.repeat(300)).length, 255);
});

test('production uploads fail closed when no malware scanner is configured', async () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldHost = process.env.CLAMAV_HOST;
  process.env.NODE_ENV = 'production';
  delete process.env.CLAMAV_HOST;
  try {
    await assert.rejects(scanBuffer(Buffer.from('file')), { code: 'UPLOAD_SCANNER_UNAVAILABLE' });
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldNodeEnv;
    if (oldHost === undefined) delete process.env.CLAMAV_HOST; else process.env.CLAMAV_HOST = oldHost;
  }
});

test('ClamAV INSTREAM clean response is accepted after the complete file is streamed', async () => {
  const payload = Buffer.alloc(200 * 1024, 0x61);
  let receivedBytes = 0;
  const server = net.createServer(socket => {
    socket.on('data', data => { receivedBytes += data.length; });
    socket.on('end', () => socket.end(Buffer.from('stream: OK\0')));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const result = await scanBuffer(payload, {
      host: '127.0.0.1', port: server.address().port, timeoutMs: 5000,
    });
    assert.deepEqual(result, { scanned: true, clean: true });
    assert.ok(receivedBytes >= payload.length, 'the scanner must receive the complete file before it can report clean');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('scanner connection failure is reported as unavailable', async () => {
  await assert.rejects(
    scanBuffer(Buffer.from('fixture'), { host: '127.0.0.1', port: 1, timeoutMs: 500 }),
    { code: 'UPLOAD_SCANNER_UNAVAILABLE' },
  );
});

test('ClamAV scanner errors and timeouts fail closed', async () => {
  const errorServer = createClamAvMockServer('stream: ERROR\0');
  await new Promise(resolve => errorServer.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(
      scanBuffer(Buffer.from('fixture'), { host: '127.0.0.1', port: errorServer.address().port, timeoutMs: 1000 }),
      { code: 'UPLOAD_SCANNER_UNAVAILABLE' },
    );
  } finally {
    await new Promise(resolve => errorServer.close(resolve));
  }

  const silentServer = net.createServer(() => {});
  await new Promise(resolve => silentServer.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(
      scanBuffer(Buffer.from('fixture'), { host: '127.0.0.1', port: silentServer.address().port, timeoutMs: 100 }),
      { code: 'UPLOAD_SCANNER_UNAVAILABLE' },
    );
  } finally {
    await new Promise(resolve => silentServer.close(resolve));
  }
});

test('ClamAV malware response rejects the upload', async () => {
  const server = createClamAvMockServer('stream: Eicar-Test-Signature FOUND\0');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await assert.rejects(
      scanBuffer(Buffer.from('unsafe fixture'), { host: '127.0.0.1', port: server.address().port, timeoutMs: 2000 }),
      { code: 'MALWARE_DETECTED' },
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
