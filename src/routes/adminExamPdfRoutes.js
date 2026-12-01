const express = require('express');
const router = express.Router();
const examPdfController = require('../controllers/examPdfController');
const { authenticateAdmin } = require('../middleware/authMiddleware');
const { handlePdfUpload } = require('../middleware/pdfUpload');

const attachQueryToken = (req, res, next) => {
  if (!req.headers.authorization && req.query && req.query.token) {
    req.headers.authorization = `Bearer ${req.query.token}`;
  }
  next();
};

router.post('/upload', authenticateAdmin, handlePdfUpload, examPdfController.uploadExamPdfsHandler);
router.get('/', authenticateAdmin, examPdfController.getAdminExamPdfsHandler);
router.get('/:id', authenticateAdmin, examPdfController.getAdminExamPdfByIdHandler);
router.put('/:id', authenticateAdmin, examPdfController.updateExamPdfHandler);
router.delete('/:id', authenticateAdmin, examPdfController.deleteExamPdfHandler);
router.post('/:id/replace', authenticateAdmin, handlePdfUpload, examPdfController.replaceExamPdfHandler);

const adminStream = examPdfController.createStreamPdfHandler(true);
router.options('/:id/view', adminStream);
router.get('/:id/view', attachQueryToken, authenticateAdmin, adminStream);
router.options('/:id/download', adminStream);
router.get('/:id/download', attachQueryToken, authenticateAdmin, adminStream);

module.exports = router;
