const express = require('express');
const Assignment = require('../models/Assignment');
const Course = require('../models/Course');
const { auth, authorize } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Ensure upload directory exists
const uploadsDir = path.resolve(__dirname, '..', 'uploads', 'assignments');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${unique}-${safeName}`);
  }
});

const upload = multer({ storage });

const router = express.Router();

// Get all assignments
router.get('/', auth, async (req, res) => {
  try {
    const assignments = await Assignment.find()
      .populate('courseId', 'name code')
      .populate('createdBy', 'name');
    res.json(assignments);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Get assignments by course
router.get('/course/:courseId', auth, async (req, res) => {
  try {
    const assignments = await Assignment.find({ courseId: req.params.courseId });
    res.json(assignments);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Create assignment (Faculty only)
router.post('/', auth, authorize('faculty', 'admin'), async (req, res) => {
  try {
    const { courseId, title, description, dueDate } = req.body;

    if (!courseId || !title || !dueDate) {
      return res.status(400).json({ message: 'Please provide all required fields' });
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }

    const assignment = new Assignment({
      courseId,
      courseName: course.name,
      title,
      description: description || '',
      dueDate,
      createdBy: req.user._id,
      submissions: []
    });

    await assignment.save();
    res.status(201).json(assignment);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Submit assignment (Student only)
router.post('/:id/submit', auth, authorize('student'), async (req, res) => {
  try {
    const { fileUrl, fileName } = req.body;
    const assignment = await Assignment.findById(req.params.id);

    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    const existingSubmission = assignment.submissions.find(
      s => s.studentId.toString() === req.user._id.toString()
    );

    if (existingSubmission) {
      existingSubmission.status = 'submitted';
      existingSubmission.submittedAt = new Date();
      if (fileUrl) existingSubmission.fileUrl = fileUrl;
      if (fileName) existingSubmission.fileName = fileName;
    } else {
      assignment.submissions.push({
        studentId: req.user._id,
        status: 'submitted',
        submittedAt: new Date(),
        fileUrl: fileUrl || '',
        fileName: fileName || ''
      });
    }

    await assignment.save();
    res.json({ message: 'Assignment submitted successfully', assignment });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Submit assignment with file upload (multipart/form-data) - Student only
router.post('/:id/submit-file', auth, authorize('student'), upload.single('file'), async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id);

    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    // Store fileUrl as relative path from project root, use forward slashes
    const relativePath = path.join('uploads', 'assignments', req.file.filename).split(path.sep).join('/');

    const existingSubmission = assignment.submissions.find(
      s => s.studentId.toString() === req.user._id.toString()
    );

    if (existingSubmission) {
      existingSubmission.status = 'submitted';
      existingSubmission.submittedAt = new Date();
      existingSubmission.fileUrl = relativePath;
      existingSubmission.fileName = req.file.originalname;
    } else {
      assignment.submissions.push({
        studentId: req.user._id,
        status: 'submitted',
        submittedAt: new Date(),
        fileUrl: relativePath,
        fileName: req.file.originalname,
      });
    }

    await assignment.save();
    res.json({ message: 'Assignment submitted successfully', assignment });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Download a student's submission file (Faculty/Admin only)
router.get('/:id/submissions/:studentId/download', async (req, res) => {
  try {
    // Support token via Authorization header OR ?token=... query (helpful for web direct open)
    const tokenHeader = req.header('Authorization')?.replace('Bearer ', '');
    const tokenQuery = req.query.token;
    const token = tokenHeader || tokenQuery;

    if (!token) {
      return res.status(401).json({ message: 'No token, authorization denied' });
    }

    let user;
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      user = await User.findById(decoded.userId).select('-password');
      if (!user) return res.status(401).json({ message: 'User not found' });
    } catch (err) {
      return res.status(401).json({ message: 'Token is not valid' });
    }

    if (!['faculty', 'admin'].includes(user.role)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const { id, studentId } = req.params;
    const assignment = await Assignment.findById(id);
    if (!assignment) return res.status(404).json({ message: 'Assignment not found' });

    const submission = assignment.submissions.find(s => s.studentId.toString() === studentId.toString());
    if (!submission || !submission.fileUrl) return res.status(404).json({ message: 'Submission file not found' });

    const absolutePath = path.resolve(__dirname, '..', submission.fileUrl);
    if (!fs.existsSync(absolutePath)) return res.status(404).json({ message: 'File not found on server' });

    const ext = path.extname(absolutePath).toLowerCase();
    const inlineExt = ['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.txt', '.html', '.htm'];
    const downloadName = submission.fileName || path.basename(absolutePath);

    if (inlineExt.includes(ext)) {
      // Serve inline so the browser can open common formats
      res.type(ext.replace('.', ''));
      res.setHeader('Content-Disposition', `inline; filename="${downloadName}"`);
      return res.sendFile(absolutePath);
    }

    // Fallback to download for other file types
    return res.download(absolutePath, downloadName);
  } catch (error) {
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Update assignment (Faculty/Admin only)
router.put('/:id', auth, authorize('faculty', 'admin'), async (req, res) => {
  try {
    const assignment = await Assignment.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedAt: new Date() },
      { new: true }
    );
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }
    res.json(assignment);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Delete assignment (Faculty/Admin only)
router.delete('/:id', auth, authorize('faculty', 'admin'), async (req, res) => {
  try {
    const assignment = await Assignment.findByIdAndDelete(req.params.id);
    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }
    res.json({ message: 'Assignment deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;

