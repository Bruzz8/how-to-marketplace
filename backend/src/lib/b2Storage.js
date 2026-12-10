const { AwsClient } = require('aws4fetch');

const DEFAULT_ENDPOINT = 'https://s3.filebase.io';
const DEFAULT_REGION = 'auto';
const PART_SIZE = 8 * 1024 * 1024;
const MAX_PARTS = 10000;

function configuration() {
  const accessKeyId = process.env.FILEBASE_ACCESS_KEY_ID;
  const secretAccessKey = process.env.FILEBASE_SECRET_ACCESS_KEY;
  const bucket = process.env.FILEBASE_BUCKET_NAME;
  const endpoint = process.env.FILEBASE_ENDPOINT || DEFAULT_ENDPOINT;
  if (!accessKeyId || !secretAccessKey || !bucket) {
    const error = new Error('Filebase private storage is not configured.');
    error.code = 'STORAGE_NOT_CONFIGURED';
    throw error;
  }
  let parsed;
  try { parsed = new URL(endpoint); } catch { throw new Error('FILEBASE_ENDPOINT must be a valid HTTPS URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('FILEBASE_ENDPOINT must be a clean HTTPS endpoint.');
  }
  return { accessKeyId, secretAccessKey, bucket, endpoint: parsed.origin, region: process.env.FILEBASE_REGION || DEFAULT_REGION };
}

function client() {
  const { accessKeyId, secretAccessKey, region } = configuration();
  return new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region, retries: 2 });
}

function encodeKey(key) {
  return String(key).split('/').map(segment => encodeURIComponent(segment)).join('/');
}

function objectUrl(bucket, key) {
  const { endpoint } = configuration();
  return `${endpoint}/${encodeURIComponent(bucket)}/${encodeKey(key)}`;
}

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

function xmlDecode(value) {
  return String(value).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function xmlValue(xml, tag) {
  const match = String(xml).match(new RegExp(`<(?:[\\w.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}>`, 'i'));
  return match ? xmlDecode(match[1].trim()) : null;
}

function providerError(action, response, body) {
  const code = xmlValue(body, 'Code');
  const message = xmlValue(body, 'Message');
  const error = new Error(`Filebase ${action} failed (${response.status})${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`);
  error.status = response.status;
  error.code = code || 'FILEBASE_REQUEST_FAILED';
  return error;
}

async function request(key, options = {}) {
  const { bucket } = configuration();
  const response = await client().fetch(objectUrl(bucket, key), options);
  if (!response.ok) throw providerError('S3 request', response, await response.text().catch(() => ''));
  return response;
}

function createObjectKey(productId, uploadId, fileName) {
  const safeName = String(fileName || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return `studio/${productId}/${uploadId}/${safeName}`;
}

async function beginMultipartUpload({ key, contentType, metadata = {} }) {
  const headers = { 'content-type': contentType };
  for (const [name, value] of Object.entries(metadata)) {
    const safeName = String(name).toLowerCase().replace(/[^a-z0-9-]/g, '-');
    headers[`x-amz-meta-${safeName}`] = String(value);
  }
  const { bucket } = configuration();
  const response = await client().fetch(`${objectUrl(bucket, key)}?uploads`, { method: 'POST', headers });
  const body = await response.text();
  if (!response.ok) throw providerError('multipart initiation', response, body);
  const uploadId = xmlValue(body, 'UploadId');
  if (!uploadId) throw new Error('Filebase did not return a multipart upload ID.');
  return uploadId;
}

async function presignUploadPart({ key, uploadId, partNumber, expiresIn = 900 }) {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_PARTS) throw new Error('Invalid multipart part number.');
  const { bucket } = configuration();
  const url = new URL(objectUrl(bucket, key));
  url.searchParams.set('partNumber', String(partNumber));
  url.searchParams.set('uploadId', uploadId);
  url.searchParams.set('X-Amz-Expires', String(Math.min(Math.max(Number(expiresIn) || 900, 60), 900)));
  const signed = await client().sign(new Request(url, { method: 'PUT' }), { aws: { signQuery: true } });
  return signed.url.toString();
}

async function completeMultipartUpload({ key, uploadId, parts }) {
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) throw new Error('Invalid multipart completion list.');
  const normalized = parts.map(part => {
    if (!Number.isInteger(Number(part.PartNumber)) || Number(part.PartNumber) < 1 || typeof part.ETag !== 'string' || !part.ETag) {
      throw new Error('Invalid uploaded part receipt.');
    }
    return { PartNumber: Number(part.PartNumber), ETag: part.ETag };
  }).sort((a, b) => a.PartNumber - b.PartNumber);
  if (normalized.some((part, index) => part.PartNumber !== index + 1)) throw new Error('Multipart parts must be contiguous and ordered.');
  const { bucket } = configuration();
  const xml = '<CompleteMultipartUpload>' + normalized.map(part =>
    `<Part><PartNumber>${part.PartNumber}</PartNumber><ETag>${xmlEscape(part.ETag)}</ETag></Part>`).join('') + '</CompleteMultipartUpload>';
  const response = await client().fetch(`${objectUrl(bucket, key)}?uploadId=${encodeURIComponent(uploadId)}`, {
    method: 'POST', headers: { 'content-type': 'application/xml' }, body: xml,
  });
  const body = await response.text();
  if (!response.ok || /<(?:[\\w.-]+:)?Error\\b/i.test(body)) throw providerError('multipart completion', response, body);
  return { ETag: xmlValue(body, 'ETag') };
}

async function abortMultipartUpload({ key, uploadId }) {
  const { bucket } = configuration();
  const response = await client().fetch(`${objectUrl(bucket, key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: 'DELETE' });
  if (!response.ok) throw providerError('multipart cancellation', response, await response.text().catch(() => ''));
  return { aborted: true };
}

async function headObject(key) {
  const response = await request(key, { method: 'HEAD' });
  return {
    ContentLength: Number(response.headers.get('content-length') || 0),
    ContentType: response.headers.get('content-type') || undefined,
    ETag: response.headers.get('etag') || undefined,
    VersionId: response.headers.get('x-amz-version-id') || undefined,
  };
}

async function readObjectPrefix(key, bytes = 16) {
  const end = Math.max(12, Math.min(Number(bytes) || 16, 64)) - 1;
  const response = await request(key, { headers: { Range: `bytes=0-${end}` } });
  const contentRange = response.headers.get('content-range') || '';
  const rangeMatch = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
  if (response.status !== 206 || !rangeMatch || Number(rangeMatch[1]) !== 0) {
    await response.body?.cancel().catch(() => {});
    const error = new Error('Filebase did not return a valid partial-content response for object verification.');
    error.code = 'FILEBASE_RANGE_METADATA_INVALID';
    error.status = response.status;
    throw error;
  }
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    ContentLength: Number(rangeMatch[3]),
    ContentType: response.headers.get('content-type') || undefined,
    ETag: response.headers.get('etag') || undefined,
    VersionId: response.headers.get('x-amz-version-id') || undefined,
  };
}

async function createPrivateReadUrl(key, expiresIn = 300) {
  const { bucket } = configuration();
  const url = new URL(objectUrl(bucket, key));
  url.searchParams.set('X-Amz-Expires', String(Math.min(Math.max(Number(expiresIn) || 300, 60), 600)));
  const signed = await client().sign(new Request(url, { method: 'GET' }), { aws: { signQuery: true } });
  return signed.url.toString();
}

async function deleteObject(key) {
  await request(key, { method: 'DELETE' });
  return { deleted: true };
}

module.exports = {
  PART_SIZE, MAX_PARTS, configuration, createObjectKey, beginMultipartUpload,
  presignUploadPart, completeMultipartUpload, abortMultipartUpload, headObject,
  readObjectPrefix, createPrivateReadUrl, deleteObject, encodeKey, xmlValue,
};
