const path = require('path');
const examCategoryModel = require('../models/examCategoryModel');
const examPdfModel = require('../models/examPdfModel');
const {
  uploadPdfFile,
  deletePdfFile,
  getPdfFileStream,
} = require('../services/pdfStorageService');

function isPdfBuffer(buffer) {
  if (!buffer || buffer.length < 4) return false;
  return buffer.subarray(0, 4).toString('ascii') === '%PDF';
}

function parseTitles(rawTitles) {
  if (!rawTitles) return [];
  if (Array.isArray(rawTitles)) return rawTitles;
  if (typeof rawTitles === 'string') {
    const trimmed = rawTitles.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return [rawTitles];
      }
    }
    return [rawTitles];
  }
  return [];
}

function getFullUrl(req, fileUrl) {
  if (!fileUrl) return null;
  if (fileUrl.startsWith('http://') || fileUrl.startsWith('https://')) {
    return fileUrl;
  }
  const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:5001';
  return `${protocol}://${host}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;
}

function enrichPdfUrls(req, pdf) {
  if (!pdf) return null;
  return {
    ...pdf,
    viewFullUrl: getFullUrl(req, pdf.viewUrl),
    downloadFullUrl: getFullUrl(req, pdf.downloadUrl),
  };
}

// Subcategories
const getSubcategoriesHandler = async (req, res) => {
  try {
    const subcategories = await examPdfModel.getAllSubcategories();
    return res.json({
      success: true,
      data: subcategories,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch PDF subcategories',
    });
  }
};

// Admin: Upload multiple PDFs
const uploadExamPdfsHandler = async (req, res) => {
  const uploadedFiles = req.files || (req.file ? [req.file] : []);
  if (!uploadedFiles.length) {
    return res.status(400).json({
      success: false,
      error: 'Please select at least one PDF file to upload',
    });
  }

  try {
    const examCategoryId = Number(
      req.body.examCategoryId || req.body.exam_category_id || req.body.categoryId || req.body.category_id
    );
    const subcategoryIdParam = req.body.subcategoryId || req.body.subcategory_id;
    const subcategorySlugParam = req.body.subcategorySlug || req.body.subcategory_slug;

    if (!Number.isInteger(examCategoryId) || examCategoryId <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Valid examCategoryId is required',
      });
    }

    const category = await examCategoryModel.getExamCategoryById(examCategoryId);
    if (!category) {
      return res.status(404).json({
        success: false,
        error: `Exam category with ID ${examCategoryId} not found`,
      });
    }

    let subcategory = null;
    if (subcategoryIdParam) {
      subcategory = await examPdfModel.getSubcategoryById(Number(subcategoryIdParam));
    } else if (subcategorySlugParam) {
      subcategory = await examPdfModel.getSubcategoryBySlug(String(subcategorySlugParam).trim());
    }

    if (!subcategory) {
      return res.status(400).json({
        success: false,
        error: 'Valid subcategoryId or subcategorySlug (notes | question-papers) is required',
      });
    }

    const titles = parseTitles(req.body.titles || req.body.title);
    const description = req.body.description ? String(req.body.description).trim() : null;
    const status = ['published', 'draft', 'inactive'].includes(req.body.status)
      ? req.body.status
      : 'published';
    const allowDuplicate = req.body.allowDuplicate === 'true' || req.body.allowDuplicate === true;

    const created = [];
    const failed = [];

    for (let i = 0; i < uploadedFiles.length; i += 1) {
      const file = uploadedFiles[i];
      const title =
        (titles[i] && String(titles[i]).trim()) ||
        (uploadedFiles.length === 1 && req.body.title && String(req.body.title).trim()) ||
        path.parse(file.originalname).name;

      if (!isPdfBuffer(file.buffer)) {
        failed.push({
          originalName: file.originalname,
          error: 'Invalid PDF file content. Only genuine PDF files are allowed.',
        });
        continue;
      }

      if (!allowDuplicate) {
        const duplicate = await examPdfModel.findDuplicatePdf({
          examCategoryId: category.id,
          subcategoryId: subcategory.id,
          originalName: file.originalname,
          title,
        });
        if (duplicate) {
          failed.push({
            originalName: file.originalname,
            error: `A PDF named "${duplicate.title}" (${duplicate.original_name}) already exists in ${category.name} → ${subcategory.name}`,
          });
          continue;
        }
      }

      try {
        const stored = await uploadPdfFile(
          file.buffer,
          file.originalname,
          file.mimetype || 'application/pdf'
        );

        const record = await examPdfModel.createExamPdf({
          exam_category_id: category.id,
          subcategory_id: subcategory.id,
          title,
          description,
          file_name: stored.fileName,
          original_name: file.originalname,
          file_path: stored.filePath,
          file_url: stored.fileUrl,
          storage_provider: stored.storageProvider,
          file_size: file.size,
          mime_type: file.mimetype || 'application/pdf',
          status,
        });

        created.push(enrichPdfUrls(req, record));
      } catch (fileErr) {
        failed.push({
          originalName: file.originalname,
          error: fileErr.message || 'Upload failed',
        });
      }
    }

    if (created.length === 0) {
      const hasDuplicate = failed.some((f) => f.error.includes('already exists'));
      return res.status(hasDuplicate ? 409 : 400).json({
        success: false,
        error: failed[0]?.error || 'No PDFs were uploaded',
        failed,
      });
    }

    return res.status(201).json({
      success: true,
      message: `${created.length} PDF(s) uploaded to ${category.name} → ${subcategory.name}`,
      count: created.length,
      data: created,
      failed,
    });
  } catch (error) {
    console.error('Error uploading exam PDFs:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to upload PDFs',
    });
  }
};

// Admin: List PDFs
const getAdminExamPdfsHandler = async (req, res) => {
  try {
    const {
      categoryId,
      examCategoryId,
      subcategoryId,
      status,
      search,
      sortBy,
      order,
      page,
      limit,
    } = req.query;

    const result = await examPdfModel.getAllExamPdfs({
      categoryId: examCategoryId || categoryId,
      subcategoryId,
      status,
      search,
      sortBy,
      order,
      page,
      limit,
      publishedOnly: false,
      isAdmin: true,
    });

    return res.json({
      success: true,
      data: result.pdfs.map((p) => enrichPdfUrls(req, p)),
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch exam PDFs',
    });
  }
};

// Admin: Get single PDF
const getAdminExamPdfByIdHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const pdf = await examPdfModel.getExamPdfById(id, { isAdmin: true });
    if (!pdf) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    return res.json({
      success: true,
      data: enrichPdfUrls(req, pdf),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch PDF details',
    });
  }
};

// Admin: Update PDF metadata
const updateExamPdfHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const existing = await examPdfModel.getExamPdfById(id, { isAdmin: true });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    const { title, description, status, examCategoryId, subcategoryId } = req.body;
    if (title !== undefined && !String(title).trim()) {
      return res.status(400).json({ success: false, error: 'Title cannot be empty' });
    }

    if (examCategoryId !== undefined) {
      const cat = await examCategoryModel.getExamCategoryById(Number(examCategoryId));
      if (!cat) {
        return res.status(404).json({ success: false, error: 'Exam category not found' });
      }
    }

    if (subcategoryId !== undefined) {
      const sub = await examPdfModel.getSubcategoryById(Number(subcategoryId));
      if (!sub) {
        return res.status(404).json({ success: false, error: 'Subcategory not found' });
      }
    }

    const updated = await examPdfModel.updateExamPdf(id, {
      title,
      description,
      status,
      exam_category_id: examCategoryId,
      subcategory_id: subcategoryId,
    });

    return res.json({
      success: true,
      message: 'PDF updated successfully',
      data: enrichPdfUrls(req, updated),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to update PDF',
    });
  }
};

// Admin: Replace PDF file while keeping existing record
const replaceExamPdfHandler = async (req, res) => {
  const file = req.file || (req.files && req.files[0]);
  if (!file) {
    return res.status(400).json({
      success: false,
      error: 'A replacement PDF file is required',
    });
  }

  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const existing = await examPdfModel.getExamPdfById(id, { isAdmin: true });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    if (!isPdfBuffer(file.buffer)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid PDF file content. Only genuine PDF files are allowed.',
      });
    }

    const stored = await uploadPdfFile(
      file.buffer,
      file.originalname,
      file.mimetype || 'application/pdf'
    );

    const updated = await examPdfModel.replaceExamPdfFile(id, {
      file_name: stored.fileName,
      original_name: file.originalname,
      file_path: stored.filePath,
      file_url: stored.fileUrl,
      storage_provider: stored.storageProvider,
      file_size: file.size,
      mime_type: file.mimetype || 'application/pdf',
    });

    // Delete old file safely after DB update succeeds
    await deletePdfFile(existing.filePath, existing.storageProvider);

    return res.json({
      success: true,
      message: 'PDF file replaced successfully',
      data: enrichPdfUrls(req, updated),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to replace PDF file',
    });
  }
};

// Admin: Delete PDF
const deleteExamPdfHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const deleted = await examPdfModel.deleteExamPdf(id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    await deletePdfFile(deleted.filePath, deleted.storageProvider);

    return res.json({
      success: true,
      message: 'PDF deleted successfully',
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to delete PDF',
    });
  }
};

// Student: Get active exam categories
const getStudentCategoriesHandler = async (req, res) => {
  try {
    const { search } = req.query;
    const categories = await examCategoryModel.getAllExamCategories({
      search,
      publishedOnly: true,
    });
    return res.json({
      success: true,
      data: categories,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch exam categories',
    });
  }
};

// Student: Get subcategories for a specific active category
const getStudentCategorySubcategoriesHandler = async (req, res) => {
  try {
    const categoryId = Number(req.params.categoryId);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid categoryId' });
    }

    const category = await examCategoryModel.getExamCategoryById(categoryId, {
      publishedOnly: true,
    });
    if (!category) {
      return res.status(404).json({ success: false, error: 'Exam category not found' });
    }

    const subcategories = await examPdfModel.getSubcategoriesForCategory(categoryId, {
      publishedOnly: true,
    });

    return res.json({
      success: true,
      category,
      data: subcategories,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch subcategories',
    });
  }
};

// Student: List published PDFs
const getStudentExamPdfsHandler = async (req, res) => {
  try {
    const { categoryId, subcategoryId, search, sortBy, order, page, limit } = req.query;

    const result = await examPdfModel.getAllExamPdfs({
      categoryId,
      subcategoryId,
      search,
      sortBy,
      order,
      page,
      limit,
      publishedOnly: true,
      isAdmin: false,
    });

    return res.json({
      success: true,
      data: result.pdfs.map((p) => enrichPdfUrls(req, p)),
      pagination: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch PDFs',
    });
  }
};

// Student: Get single published PDF
const getStudentExamPdfByIdHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const pdf = await examPdfModel.getExamPdfById(id, {
      publishedOnly: true,
      isAdmin: false,
    });
    if (!pdf) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    return res.json({
      success: true,
      data: enrichPdfUrls(req, pdf),
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch PDF',
    });
  }
};

// Stream PDF for view or download
const createStreamPdfHandler = (isAdmin = false) => async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
    return res.status(204).end();
  }

  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid PDF ID' });
    }

    const pdf = await examPdfModel.getExamPdfById(id, {
      publishedOnly: !isAdmin,
      isAdmin,
    });
    if (!pdf) {
      return res.status(404).json({ success: false, error: 'PDF not found' });
    }

    const isDownload = req.path.endsWith('/download');
    const safeFilename = (pdf.originalName || `${pdf.title}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');

    const streamRes = await getPdfFileStream(
      pdf.filePath,
      pdf.storageProvider,
      req.headers.range
    );

    res.status(streamRes.status || 200);
    res.setHeader('Content-Type', streamRes.contentType || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${isDownload ? 'attachment' : 'inline'}; filename="${safeFilename}"`
    );
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (streamRes.contentLength) {
      res.setHeader('Content-Length', streamRes.contentLength);
    }
    if (streamRes.contentRange) {
      res.setHeader('Content-Range', streamRes.contentRange);
    }

    streamRes.stream.on('error', (streamErr) => {
      console.error('PDF stream error:', streamErr.message);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: 'Error streaming PDF file' });
      }
    });

    streamRes.stream.pipe(res);
  } catch (error) {
    const status = error.status || 500;
    if (!res.headersSent) {
      return res.status(status).json({
        success: false,
        error: error.message || 'Failed to stream PDF',
      });
    }
  }
};

module.exports = {
  getSubcategoriesHandler,
  uploadExamPdfsHandler,
  getAdminExamPdfsHandler,
  getAdminExamPdfByIdHandler,
  updateExamPdfHandler,
  replaceExamPdfHandler,
  deleteExamPdfHandler,
  getStudentCategoriesHandler,
  getStudentCategorySubcategoriesHandler,
  getStudentExamPdfsHandler,
  getStudentExamPdfByIdHandler,
  createStreamPdfHandler,
};
