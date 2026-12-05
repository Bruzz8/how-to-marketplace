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

module.exports = { uploadProductCover, deliveryUrl };
