const mongoose = require('mongoose');

const EventSchema = new mongoose.Schema(
  {
    event: { type: String, required: true },
    date: { type: String, required: true },
    attendees: { type: String, required: true },
    dateValue: { type: Date }, // optional parsed date for filtering upcoming events
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Event', EventSchema);

