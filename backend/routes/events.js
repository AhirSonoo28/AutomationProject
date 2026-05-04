const express = require('express');
const Event = require('../models/Event');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Get all events (upcoming first)
router.get('/', auth, async (req, res) => {
  try {
    const events = await Event.find().sort({ createdAt: -1 });
    res.json(events);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Create event
router.post('/', auth, async (req, res) => {
  try {
    const { event, date, attendees, dateValue } = req.body;
    if (!event || !date || !attendees) {
      return res.status(400).json({ message: 'Please provide event, date and attendees' });
    }

    const parsedDateValue = dateValue ? new Date(dateValue) : null;

    const newEvent = new Event({
      event,
      date,
      attendees,
      dateValue: parsedDateValue && !isNaN(parsedDateValue.getTime()) ? parsedDateValue : undefined,
      createdBy: req.user?._id,
    });

    await newEvent.save();
    res.status(201).json(newEvent);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// Delete event
router.delete('/:id', auth, async (req, res) => {
  try {
    const deleted = await Event.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ message: 'Event not found' });
    }
    res.json({ message: 'Event deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;

