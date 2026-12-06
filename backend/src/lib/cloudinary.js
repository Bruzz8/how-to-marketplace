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


function mediaResourceType(mediaType) {
  if (mediaType === 'image') return 'image';
  if (mediaType === 'video') return 'video';
  return 'raw';
}

async function uploadLessonMedia(buffer, contentType, productId, lessonId, mediaType, filename) {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `how-to/products/${productId}/lessons/${lessonId}/${mediaType}`;
  const publicId = `asset-${crypto.randomBytes(12).toString('hex')}`;
  const resourceType = mediaResourceType(mediaType);
  const signed = { folder, overwrite: 'false', public_id: publicId, timestamp: String(timestamp), type: 'authenticated' };
  const signatureBase = Object.keys(signed).sort().map(key => `${key}=${signed[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), filename || 'learning-material');
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('overwrite', 'false');
  form.append('type', 'authenticated');
  form.append('signature', signature);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(60000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.public_id || !Number.isFinite(result.bytes)) {
    const error = new Error('The learning file could not be stored securely.');
    error.code = 'STORAGE_UPLOAD_FAILED';
    throw error;
  }
  return { publicId: result.public_id, bytes: result.bytes, format: result.format || null };
}

async function deleteLessonMedia(publicId, mediaType) {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfiguration();
  const timestamp = Math.floor(Date.now() / 1000);
  const signed = { public_id: publicId, timestamp: String(timestamp), type: 'authenticated' };
  const signatureBase = Object.keys(signed).sort().map(key => `${key}=${signed[key]}`).join('&');
  const signature = crypto.createHash('sha1').update(signatureBase + apiSecret).digest('hex');
  const form = new URLSearchParams({ public_id: publicId, timestamp: String(timestamp), type: 'authenticated', api_key: apiKey, signature });
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${mediaResourceType(mediaType)}/destroy`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form,
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !['ok', 'not found'].includes(result.result)) {
    const error = new Error('The learning file could not be removed from storage.');
    error.code = 'STORAGE_DELETE_FAILED';
    throw error;
  }
  return result.result;
}


function authenticatedLessonMediaUrl(publicId, mediaType, contentType) {
  const { cloudName, apiSecret } = cloudinaryConfiguration();
  const extensions = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'application/pdf': 'pdf',
  };
  const extension = extensions[contentType];
  const resourceType = mediaResourceType(mediaType);
  if (!extension || !['image', 'video', 'document'].includes(mediaType) ||
      typeof publicId !== 'string' || !/^how-to\/products\/[0-9a-f-]{36}\/lessons\/[0-9a-f-]{36}\/(image|video|document)\/asset-[a-f0-9]{24}$/.test(publicId)) {
    throw new Error('Stored learning media reference is invalid.');
  }
  const signedPath = `${publicId}.${extension}`;
  const signature = crypto.createHash('sha1')
    .update(signedPath + apiSecret, 'utf8')
    .digest('base64url')
    .slice(0, 8);
  const encodedPublicId = publicId.split('/').map(encodeURIComponent).join('/');
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/${resourceType}/authenticated/s--${signature}--/${encodedPublicId}.${extension}`;
}

module.exports = { uploadProductCover, deliveryUrl, uploadLessonMedia, deleteLessonMedia, authenticatedLessonMediaUrl };
