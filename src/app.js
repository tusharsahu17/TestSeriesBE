require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { createDbConnection } = require('./config/db');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/adminRoutes');
const adminUserRoutes = require('./routes/adminUserRoutes');
const adminDashboardRoutes = require('./routes/adminDashboardRoutes');
const adminEnrollmentRoutes = require('./routes/adminEnrollmentRoutes');
const adminPaymentRoutes = require('./routes/adminPaymentRoutes');
const adminTestRoutes = require('./routes/adminTestRoutes');
const adminQuestionRoutes = require('./routes/adminQuestionRoutes');
const adminSubjectHierarchyRoutes = require('./routes/adminSubjectHierarchyRoutes');
const adminResultRoutes = require('./routes/adminResultRoutes');
const adminLeaderboardRoutes = require('./routes/adminLeaderboardRoutes');
const adminCategoryRoutes = require('./routes/adminCategoryRoutes');
const examRoutes = require('./routes/examRoutes');
const subjectRoutes = require('./routes/subjectRoutes');
const testRoutes = require('./routes/testRoutes');
const attemptRoutes = require('./routes/attemptRoutes');
const userDashboardRoutes = require('./routes/userDashboardRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const pdfRoutes = require('./routes/pdfRoutes');
const pdfCategoryRoutes = require('./routes/pdfCategoryRoutes');
const examCategoryRoutes = require('./routes/examCategoryRoutes');
const pdfSubcategoryRoutes = require('./routes/pdfSubcategoryRoutes');
const adminExamPdfRoutes = require('./routes/adminExamPdfRoutes');
const examPdfRoutes = require('./routes/examPdfRoutes');
const { initPdfTables } = require('./config/initPdf');
const { initExamPdfTables } = require('./config/initExamPdf');
const { initQuestionBankAdmin } = require('./config/initQuestionBankAdmin');
const { initTestsAdmin } = require('./config/initTestsAdmin');
const { initTopicWiseTests, ensureTopicWiseTests } = require('./config/initTopicWiseTests');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./config/swagger');

// Avoid running 4 sequential DDL migrations on every serverless cold start unless opted in
if (process.env.AUTO_INIT_DB === 'true') {
  (async () => {
    try {
      await initPdfTables();
      await initExamPdfTables();
      await initQuestionBankAdmin();
      await initTestsAdmin();
      await ensureTopicWiseTests();
    } catch (err) {
      console.warn('Database auto-init warning:', err.message);
    }
  })();
}

const app = express();
app.enable('trust proxy');

const corsOptions = {
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Range'],
  exposedHeaders: ['Content-Disposition', 'Content-Length', 'Content-Range', 'Content-Type', 'Accept-Ranges'],
};

app.use(cors(corsOptions));
app.use(express.json());

// Serve uploaded static files with CORS & cross-origin resource policy
app.use(
  '/uploads',
  express.static(path.join(__dirname, '../uploads'), {
    setHeaders: (res) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    },
  })
);

app.use('/api/auth', authRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/attempts', attemptRoutes);
app.use('/api/user', userDashboardRoutes);
app.use('/api/upload', uploadRoutes);

// PDF and Category Routes
app.use('/api/pdfs', pdfRoutes);
app.use('/api/pdf-categories', pdfCategoryRoutes);
app.use('/api/admin/pdfs', pdfRoutes);
app.use('/api/admin/pdf-categories', pdfCategoryRoutes);

// Exam-Wise PDF Management System Routes
app.use('/api/exam-categories', examCategoryRoutes);
app.use('/api/pdf-subcategories', pdfSubcategoryRoutes);
app.use('/api/admin/exam-pdfs', adminExamPdfRoutes);
app.use('/api/exam-pdfs', examPdfRoutes);

app.use('/api/admin/auth', adminRoutes);
app.use('/api/admin/users', adminUserRoutes);
app.use('/api/admin/dashboard', adminDashboardRoutes);
app.use('/api/admin/enrollments', adminEnrollmentRoutes);
app.use('/api/admin/payments', adminPaymentRoutes);
app.use('/api/admin/exams', examRoutes);
app.use('/api/admin/subjects', subjectRoutes);
app.use('/api/admin/tests', adminTestRoutes);
app.use('/api/admin/questions', adminQuestionRoutes);
app.use('/api/admin/hierarchy', adminSubjectHierarchyRoutes);
app.use('/api/admin/results', adminResultRoutes);
app.use('/api/admin/leaderboards', adminLeaderboardRoutes);
app.use('/api/admin/categories', adminCategoryRoutes);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/', (req, res) => {
  res.json({ message: 'Welcome to the Node.js API!' });
});

app.get('/db-status', async (req, res) => {
  try {
    const connection = await createDbConnection();
    await connection.ping();
    await connection.end();
    res.json({ status: 'Connected to the database successfully!' });
  } catch (error) {
    res.status(500).json({ status: 'Database connection failed', error: error.message });
  }
});

module.exports = app;
