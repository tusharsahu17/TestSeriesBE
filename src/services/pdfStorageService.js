const fs = require('fs');
const path = require('path');
const {
  uploadToGoogleDrive,
  deleteFromGoogleDrive,
  getFileStreamFromGoogleDrive,
} = require('./googleDriveService');

const LOCAL_PDF_DIR = path.join(__dirname, '../../uploads/exam-pdfs');

function ensureLocalDir() {
  if (!fs.existsSync(LOCAL_PDF_DIR)) {
    fs.mkdirSync(LOCAL_PDF_DIR, { recursive: true });
  }
}

function hasGoogleDriveConfig() {
  const hasOAuth = Boolean(
    process.env.GOOGLE_REFRESH_TOKEN &&
      process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET
  );
  const hasServiceAccount = Boolean(
    process.env.GOOGLE_DRIVE_CLIENT_EMAIL && process.env.GOOGLE_DRIVE_PRIVATE_KEY
  );
  return hasOAuth || hasServiceAccount;
}

function getStorageDriver() {
  const driver = (process.env.PDF_STORAGE_DRIVER || 'auto').toLowerCase().trim();
  if (driver === 'local' || driver === 'google_drive') {
    return driver;
  }
  return 'auto';
}

function sanitizeFilename(originalName) {
  const parsed = path.parse(originalName || 'document.pdf');
  const safeBase = (parsed.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = parsed.ext && parsed.ext.toLowerCase() === '.pdf' ? '.pdf' : '.pdf';
  return `${Date.now()}-${Math.round(Math.random() * 1e9)}-${safeBase}${ext}`;
}

async function saveLocally(fileBuffer, originalName) {
  ensureLocalDir();
  const storedName = sanitizeFilename(originalName);
  const absPath = path.join(LOCAL_PDF_DIR, storedName);
  await fs.promises.writeFile(absPath, fileBuffer);
  const relPath = `uploads/exam-pdfs/${storedName}`;
  return {
    storageProvider: 'local',
    fileName: storedName,
    filePath: relPath,
    fileUrl: `/${relPath}`,
  };
}

/**
 * Upload a PDF buffer using the configured storage driver.
 */
async function uploadPdfFile(fileBuffer, originalName, mimeType = 'application/pdf') {
  const driver = getStorageDriver();

  if (driver === 'google_drive' || (driver === 'auto' && hasGoogleDriveConfig())) {
    try {
      const driveResult = await uploadToGoogleDrive(fileBuffer, originalName, mimeType);
      return {
        storageProvider: 'google_drive',
        fileName: driveResult.fileName,
        filePath: driveResult.fileId,
        fileUrl: driveResult.webViewLink,
      };
    } catch (err) {
      if (driver === 'google_drive') {
        throw err;
      }
      console.warn(
        `Google Drive upload failed (${err.message}); falling back to local storage.`
      );
    }
  }

  return await saveLocally(fileBuffer, originalName);
}

/**
 * Safely delete a stored PDF file from its storage provider.
 */
async function deletePdfFile(filePath, storageProvider) {
  if (!filePath) return;

  const provider =
    storageProvider ||
    (filePath.startsWith('uploads/') || filePath.startsWith('/uploads/') || path.isAbsolute(filePath)
      ? 'local'
      : 'google_drive');

  if (provider === 'local') {
    try {
      const resolved = path.isAbsolute(filePath)
        ? filePath
        : path.join(__dirname, '../..', filePath.replace(/^\/+/, ''));
      if (fs.existsSync(resolved)) {
        await fs.promises.unlink(resolved);
      }
    } catch (err) {
      console.warn(`Failed to delete local PDF at ${filePath}:`, err.message);
    }
    return;
  }

  await deleteFromGoogleDrive(filePath);
}

/**
 * Get a readable stream for viewing or downloading a PDF file.
 */
async function getPdfFileStream(filePath, storageProvider, rangeHeader) {
  const provider =
    storageProvider ||
    (filePath && (filePath.startsWith('uploads/') || filePath.startsWith('/uploads/') || path.isAbsolute(filePath))
      ? 'local'
      : 'google_drive');

  if (provider === 'local') {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(__dirname, '../..', filePath.replace(/^\/+/, ''));

    if (!fs.existsSync(resolved)) {
      const err = new Error('PDF file not found on disk');
      err.status = 404;
      throw err;
    }

    const stat = await fs.promises.stat(resolved);
    const totalSize = stat.size;

    if (rangeHeader) {
      const parts = rangeHeader.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
      if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && end < totalSize) {
        const chunkSize = end - start + 1;
        return {
          stream: fs.createReadStream(resolved, { start, end }),
          status: 206,
          contentLength: String(chunkSize),
          contentRange: `bytes ${start}-${end}/${totalSize}`,
          contentType: 'application/pdf',
        };
      }
    }

    return {
      stream: fs.createReadStream(resolved),
      status: 200,
      contentLength: String(totalSize),
      contentRange: null,
      contentType: 'application/pdf',
    };
  }

  return await getFileStreamFromGoogleDrive(filePath, rangeHeader);
}

module.exports = {
  uploadPdfFile,
  deletePdfFile,
  getPdfFileStream,
  LOCAL_PDF_DIR,
};
