const {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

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
  return new S3Client({
    region: REGION,
    endpoint: ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
}

function createObjectKey(productId, uploadId, fileName) {
  const safeName = String(fileName || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return `studio/${productId}/${uploadId}/${safeName}`;
}

async function beginMultipartUpload({ key, contentType, metadata = {} }) {
  const { bucket } = configuration();
  const result = await client().send(new CreateMultipartUploadCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    Metadata: metadata,
    ServerSideEncryption: 'AES256',
  }));
  if (!result.UploadId) throw new Error('B2 did not return a multipart upload ID.');
  return result.UploadId;
}

async function presignUploadPart({ key, uploadId, partNumber, expiresIn = 900 }) {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_PARTS) {
    throw new Error('Invalid multipart part number.');
  }
  const { bucket } = configuration();
  return getSignedUrl(client(), new UploadPartCommand({
    Bucket: bucket, Key: key, UploadId: uploadId, PartNumber: partNumber,
  }), { expiresIn });
}

async function completeMultipartUpload({ key, uploadId, parts }) {
  const { bucket } = configuration();
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > MAX_PARTS) {
    throw new Error('Invalid multipart completion list.');
  }
  const normalized = parts.map((part) => {
    if (!Number.isInteger(Number(part.PartNumber)) || Number(part.PartNumber) < 1
        || typeof part.ETag !== 'string' || !part.ETag) {
      throw new Error('Invalid uploaded part receipt.');
    }
    return { PartNumber: Number(part.PartNumber), ETag: part.ETag };
  }).sort((a, b) => a.PartNumber - b.PartNumber);
  if (normalized.some((part, index) => part.PartNumber !== index + 1)) {
    throw new Error('Multipart parts must be contiguous and ordered.');
  }
  return client().send(new CompleteMultipartUploadCommand({
    Bucket: bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: normalized },
  }));
}

async function abortMultipartUpload({ key, uploadId }) {
  const { bucket } = configuration();
  return client().send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }));
}

async function headObject(key) {
  const { bucket } = configuration();
  return client().send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
}

async function readObjectPrefix(key, bytes = 16) {
  const { bucket } = configuration();
  const result = await client().send(new GetObjectCommand({
    Bucket: bucket, Key: key, Range: 'bytes=0-' + (Math.max(12, Math.min(Number(bytes) || 16, 64)) - 1),
  }));
  if (!result.Body) throw new Error('B2 returned an empty object body.');
  if (typeof result.Body.transformToByteArray === 'function') {
    return Buffer.from(await result.Body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of result.Body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function createPrivateReadUrl(key, expiresIn = 300) {
  const { bucket } = configuration();
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: bucket, Key: key }), {
    expiresIn: Math.min(Math.max(Number(expiresIn) || 300, 60), 600),
  });
}

async function deleteObject(key) {
  const { bucket } = configuration();
  return client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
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
  createPrivateReadUrl,
  deleteObject,
};
