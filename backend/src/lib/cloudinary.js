const crypto = require('crypto');

function cloudinaryConfiguration() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    const error = new Error('Product image storage is not configured. Set the Cloudinary environment variables.');
    error.code = 'STORAGE_NOT_CONFIGURED';
    throw error;
  }
  return { cloudName, apiKey, apiSecret };
}

function deliveryUrl(publicId) {
  const { cloudName } = cloudinaryConfiguration();
  const encodedId = publicId.split('/').map(encodeURIComponent).join('/');
  return `https://res.cloudinary.com/${cloudName}/image/upload/f_auto,q_auto,w_1200,h_675,c_fill,g_auto/${encodedId}`;
}

async function uploadProductCover(buffer, contentType, productId) {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `how-to/products/${productId}/covers`;
  const publicId = `cover-${crypto.randomBytes(8).toString('hex')}`;
  const signed = { folder, overwrite: 'true', public_id: publicId, timestamp: String(timestamp) };
  const signatureBase = Object.keys(signed).sort().map(key => `${key}=${signed[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), 'cover');
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('overwrite', 'true');
  form.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.public_id || !Number.isFinite(result.width) || !Number.isFinite(result.height)) {
    const error = new Error('The image could not be processed by the image storage provider.');
    error.code = 'STORAGE_UPLOAD_FAILED';
    throw error;
  }
  if (result.width < 320 || result.height < 180) {
    const error = new Error('Choose an image at least 320 × 180 pixels.');
    error.code = 'IMAGE_DIMENSIONS_TOO_SMALL';
    throw error;
  }
  return {
    publicId: result.public_id,
    url: deliveryUrl(result.public_id),
    width: result.width,
    height: result.height,
    bytes: result.bytes,
    format: result.format,
  };
}


function signStudioChunkedUpload(publicId, resourceType) {
  const { apiSecret } = cloudinaryConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = { overwrite: 'false', public_id: publicId, timestamp: String(timestamp), type: 'authenticated' };
  const signatureBase = Object.keys(signed).sort().map(key => key + '=' + signed[key]).join('&');
  return { timestamp, signature: crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex') };
}

function createStudioChunkedUploadAuthorization(productId, assetKind) {
  const { cloudName, apiKey } = cloudinaryConfiguration();
  const resourceType = assetKind === 'video' ? 'video' : 'image';
  const publicId = 'how-to/private-studio/' + productId + '/' + assetKind + '/asset-' + crypto.randomBytes(16).toString('hex');
  const signed = signStudioChunkedUpload(publicId, resourceType);
  return {
    cloudName, apiKey, resourceType, timestamp: signed.timestamp, publicId, signature: signed.signature,
    uploadUrl: 'https://api.cloudinary.com/v1_1/' + encodeURIComponent(cloudName) + '/' + resourceType + '/upload',
    assetType: 'authenticated',
  };
}

function verifyCloudinaryUploadResponse(result, expectedPublicId, expectedResourceType, expectedBytes) {
  const allowedFormats = expectedResourceType === 'video' ? ['mp4','webm'] : ['jpg','jpeg','png','webp'];
  if (!result || result.public_id !== expectedPublicId || result.resource_type !== expectedResourceType
      || result.type !== 'authenticated' || Number(result.bytes) !== Number(expectedBytes)
      || !allowedFormats.includes(String(result.format || '').toLowerCase())
      || !Number.isInteger(Number(result.version)) || typeof result.signature !== 'string') return false;
  const { apiSecret } = cloudinaryConfiguration();
  const expected = crypto.createHash('sha1').update('public_id=' + result.public_id + '&version=' + result.version + apiSecret).digest('hex');
  const actual = result.signature.toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(actual)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(actual, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function uploadAuthenticatedStudioMedia(buffer, contentType, productId, assetKind) {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfiguration();
  const resourceType = assetKind === 'video' ? 'video' : 'image';
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `how-to/private-studio/${productId}/${assetKind}`;
  const publicId = `${folder}/asset-${crypto.randomBytes(16).toString('hex')}`;
  const signed = {
    overwrite: 'false',
    public_id: publicId,
    timestamp: String(timestamp),
    type: 'authenticated',
  };
  const signatureBase = Object.keys(signed).sort().map(key => `${key}=${signed[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), 'studio-media');
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('public_id', publicId);
  form.append('overwrite', 'false');
  form.append('type', 'authenticated');
  form.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(45000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.public_id !== publicId || result.type !== 'authenticated') {
    const error = new Error('The private media upload could not be completed.');
    error.code = 'STORAGE_UPLOAD_FAILED';
    throw error;
  }
  return {
    publicId: result.public_id,
    resourceType,
    contentType,
    format: result.format || null,
    bytes: Number(result.bytes) || buffer.byteLength,
    width: Number.isFinite(result.width) ? result.width : null,
    height: Number.isFinite(result.height) ? result.height : null,
    duration: Number.isFinite(result.duration) ? result.duration : null,
  };
}


async function deleteAuthenticatedStudioMedia(resourceType, publicId) {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = { public_id: publicId, timestamp: String(timestamp), type: 'authenticated' };
  const signatureBase = Object.keys(signed).sort().map(key => `${key}=${signed[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex');
  const form = new FormData();
  form.append('public_id', publicId);
  form.append('timestamp', String(timestamp));
  form.append('type', 'authenticated');
  form.append('api_key', apiKey);
  form.append('signature', signature);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/destroy`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(20000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.result !== 'ok' && result.result !== 'not found') {
    throw new Error('Private media cleanup failed.');
  }
  return true;
}

module.exports = { uploadProductCover, deliveryUrl, uploadAuthenticatedStudioMedia, deleteAuthenticatedStudioMedia, createStudioChunkedUploadAuthorization, signStudioChunkedUpload, verifyCloudinaryUploadResponse };
