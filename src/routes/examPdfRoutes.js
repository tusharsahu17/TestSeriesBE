const express = require('express');
const router = express.Router();
const examPdfController = require('../controllers/examPdfController');

// Specific routes before /:id
router.get('/categories', examPdfController.getStudentCategoriesHandler);
router.get('/:categoryId/subcategories', examPdfController.getStudentCategorySubcategoriesHandler);
router.get('/', examPdfController.getStudentExamPdfsHandler);
router.get('/:id', examPdfController.getStudentExamPdfByIdHandler);

const studentStream = examPdfController.createStreamPdfHandler(false);
router.options('/:id/view', studentStream);
router.get('/:id/view', studentStream);
router.options('/:id/download', studentStream);
router.get('/:id/download', studentStream);

module.exports = router;
