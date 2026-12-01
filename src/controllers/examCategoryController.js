const examCategoryModel = require('../models/examCategoryModel');
const { deletePdfFile } = require('../services/pdfStorageService');

const getAllExamCategoriesHandler = async (req, res) => {
  try {
    const { status, search } = req.query;
    const categories = await examCategoryModel.getAllExamCategories({
      status,
      search,
      publishedOnly: false,
    });
    return res.json({
      success: true,
      data: categories,
    });
  } catch (error) {
    console.error('Error fetching exam categories:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to fetch exam categories',
    });
  }
};

const createExamCategoryHandler = async (req, res) => {
  try {
    const { name, slug, description, status } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({
        success: false,
        error: 'Category name is required',
      });
    }

    const category = await examCategoryModel.createExamCategory({
      name,
      slug,
      description,
      status,
    });

    return res.status(201).json({
      success: true,
      message: 'Exam category created successfully',
      data: category,
    });
  } catch (error) {
    const statusCode = error.status || 500;
    return res.status(statusCode).json({
      success: false,
      error: error.message || 'Failed to create exam category',
    });
  }
};

const updateExamCategoryHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid category ID' });
    }

    const { name, slug, description, status } = req.body;
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ success: false, error: 'Category name cannot be empty' });
    }

    const updated = await examCategoryModel.updateExamCategory(id, {
      name,
      slug,
      description,
      status,
    });

    if (!updated) {
      return res.status(404).json({ success: false, error: 'Exam category not found' });
    }

    return res.json({
      success: true,
      message: 'Exam category updated successfully',
      data: updated,
    });
  } catch (error) {
    const statusCode = error.status || 500;
    return res.status(statusCode).json({
      success: false,
      error: error.message || 'Failed to update exam category',
    });
  }
};

const deleteExamCategoryHandler = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid category ID' });
    }

    const result = await examCategoryModel.deleteExamCategory(id);
    if (!result) {
      return res.status(404).json({ success: false, error: 'Exam category not found' });
    }

    // Safely remove all associated physical/cloud files so no orphaned files remain
    for (const pdf of result.associatedPdfs) {
      await deletePdfFile(pdf.file_path, pdf.storage_provider);
    }

    return res.json({
      success: true,
      message: 'Exam category and associated PDFs deleted successfully',
      deletedPdfCount: result.associatedPdfs.length,
    });
  } catch (error) {
    console.error('Error deleting exam category:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to delete exam category',
    });
  }
};

module.exports = {
  getAllExamCategoriesHandler,
  createExamCategoryHandler,
  updateExamCategoryHandler,
  deleteExamCategoryHandler,
};
