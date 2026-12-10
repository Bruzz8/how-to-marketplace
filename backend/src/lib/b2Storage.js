const { AwsClient } = require('aws4fetch');

const ENDPOINT = 'https://s3.us-east-005.backblazeb2.com';
const REGION = 'us-east-005';
const PART_SIZE = 8 * 1024 * 1024;
const MAX_PARTS = 10000;

function configuration() {
  const accessKeyId = process.env.B2_APPLICATION_KEY_ID;
  const secretAccessKey = process.env.B2_APPLICATION_KEY;
  const bucket = process.env.B2_BUCKET_NAME;
  if (!accessKeyId || !secretAccessKey || !bucket) {
    const error = new Error('Backblaze B2 storage is not configured.');
    error.code = 'STORAGE_NOT_CONFIGURED';
    throw error;
  }
  return { accessKeyId, secretAccessKey, bucket };
}

function client() {
  const { accessKeyId, secretAccessKey } = configuration();
  return new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: REGION,
    retries: 2,
  });
}

function encodeKey(key) {
  return String(key).split('/').map(segment => encodeURIComponent(segment)).join('/');
}

function objectUrl(bucket, key) {
  return `${ENDPOINT}/${encodeURIComponent(bucket)}/${encodeKey(key)}`;
}

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

function xmlDecode(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlValue(xml, tag) {
  const match = String(xml).match(new RegExp(`<(?:[\\w.-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}>`, 'i'));
  return match ? xmlDecode(match[1].trim()) : null;
}

async function request(key, options = {}) {
  const { bucket } = configuration();
  const url = objectUrl(bucket, key);
  const response = await client().fetch(url, options);
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const code = xmlValue(body, 'Code');
    const message = xmlValue(body, 'Message');
    const error = new Error(
      `Backblaze B2 request failed (${response.status})${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`
    );
    error.status = response.status;
    error.code = code || 'B2_REQUEST_FAILED';
    throw error;
  }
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
  const response = await client().fetch(`${objectUrl(bucket, key)}?uploads`, {
    method: 'POST',
    headers,
  });
  const body = await response.text();
  if (!response.ok) {
    const error = new Error(
      `Backblaze B2 multipart initiation failed (${response.status})${xmlValue(body, 'Code') ? ` ${xmlValue(body, 'Code')}` : ''}`
    );
    error.code = xmlValue(body, 'Code') || 'B2_REQUEST_FAILED';
    throw error;
  }
  const uploadId = xmlValue(body, 'UploadId');
  if (!uploadId) throw new Error('B2 did not return a multipart upload ID.');
  return uploadId;
}

async function presignUploadPart({ key, uploadId, partNumber, expiresIn = 900 }) {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_PARTS) {
    throw new Error('Invalid multipart part number.');
  }
  const { bucket } = configuration();
  const url = new URL(objectUrl(bucket, key));
  url.searchParams.set('partNumber', String(partNumber));
  url.searchParams.set('uploadId', uploadId);
  const signed = await client().sign(new Request(url, { method: 'PUT' }), {
    aws: { signQuery: true, datetime: undefined },
  });
  // aws4fetch reads X-Amz-Expires from the URL for presigned requests.
  // Re-sign with the requested expiry rather than exposing credentials.
  const signingUrl = new URL(objectUrl(bucket, key));
  signingUrl.searchParams.set('partNumber', String(partNumber));
  signingUrl.searchParams.set('uploadId', uploadId);
  signingUrl.searchParams.set('X-Amz-Expires', String(Math.min(Math.max(Number(expiresIn) || 900, 60), 900)));
  const expiring = await client().sign(new Request(signingUrl, { method: 'PUT' }), {
    aws: { signQuery: true },
  });
  return expiring.url.toString();
}

async function completeMultipartUpload({ key, uploadId, parts }) {
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) {
    throw new Error('Invalid multipart completion list.');
  }
  const normalized = parts.map(part => {
    if (!Number.isInteger(Number(part.PartNumber)) || Number(part.PartNumber) < 1
        || typeof part.ETag !== 'string' || !part.ETag) {
      throw new Error('Invalid uploaded part receipt.');
    }
    return { PartNumber: Number(part.PartNumber), ETag: part.ETag };
  }).sort((a, b) => a.PartNumber - b.PartNumber);
  if (normalized.some((part, index) => part.PartNumber !== index + 1)) {
    throw new Error('Multipart parts must be contiguous and ordered.');
  }
  const { bucket } = configuration();
  const xml = '<CompleteMultipartUpload>'
    + normalized.map(part => `<Part><PartNumber>${part.PartNumber}</PartNumber><ETag>${xmlEscape(part.ETag)}</ETag></Part>`).join('')
    + '</CompleteMultipartUpload>';
  const url = `${objectUrl(bucket, key)}?uploadId=${encodeURIComponent(uploadId)}`;
  const response = await client().fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/xml' },
    body: xml,
  });
  const body = await response.text();
  if (!response.ok || /<(?:[\\w.-]+:)?Error\\b/i.test(body)) {
    const error = new Error(
      `Backblaze B2 multipart completion failed (${response.status})${xmlValue(body, 'Code') ? ` ${xmlValue(body, 'Code')}` : ''}`
    );
    error.code = xmlValue(body, 'Code') || 'B2_REQUEST_FAILED';
    throw error;
  }
  return { ETag: xmlValue(body, 'ETag') };
}

async function abortMultipartUpload({ key, uploadId }) {
  const { bucket } = configuration();
  const url = `${objectUrl(bucket, key)}?uploadId=${encodeURIComponent(uploadId)}`;
  const response = await client().fetch(url, { method: 'DELETE' });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const error = new Error(`Backblaze B2 multipart cancellation failed (${response.status})`);
    error.code = xmlValue(body, 'Code') || 'B2_REQUEST_FAILED';
    throw error;
  }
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
  return Buffer.from(await response.arrayBuffer());
}

async function createPrivateReadUrl(key, expiresIn = 300) {
  const { bucket } = configuration();
  const url = new URL(objectUrl(bucket, key));
  url.searchParams.set('X-Amz-Expires', String(Math.min(Math.max(Number(expiresIn) || 300, 60), 600)));
  const signed = await client().sign(new Request(url, { method: 'GET' }), {
    aws: { signQuery: true },
  });
  return signed.url.toString();
}

async function deleteObject(key) {
  await request(key, { method: 'DELETE' });
  return { deleted: true };
}

module.exports = {
  PART_SIZE,
  MAX_PARTS,
  configuration,
  createObjectKey,
  beginMultipartUpload,
  presignUploadPart,
  completeMultipartUpload,
  abortMultipartUpload,
  headObject,
  readObjectPrefix,
  createPrivateReadUrl,
  deleteObject,
  encodeKey,
  xmlValue,
};
