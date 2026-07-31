'use strict';

/**
 * Booking confirmation page, QR code, downloadable PDF ticket, and a public
 * QR-verification page (for gate staff scanning tickets).
 */
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');
const asyncHandler = require('../utils/asyncHandler');
const env = require('../config/env');
const Booking = require('../models/Booking');

// Short human-friendly reference from an ObjectId.
const ref = (id) => String(id).slice(-8).toUpperCase();
const verifyUrl = (req, id) => `${req.protocol}://${req.get('host')}${env.basePath}/verify/${id}`;

function loadOwnedBooking(req) {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  return Booking.findById(req.params.id)
    .populate('event', 'title venue startsAt endsAt price status image')
    .populate('user', 'name email')
    .lean();
}

// GET /bookings/:id/confirmation
const confirmation = asyncHandler(async (req, res) => {
  const booking = await loadOwnedBooking(req);
  if (!booking) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Booking not found' });
  }
  const isOwner = String(booking.user._id) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    return res.status(403).render('error', { title: 'Forbidden', statusCode: 403, message: 'This is not your booking.' });
  }

  const qrDataUrl = await QRCode.toDataURL(verifyUrl(req, booking._id), { margin: 1, width: 240 });

  res.render('bookings/confirmation', {
    title: 'Booking confirmed',
    booking,
    reference: ref(booking._id),
    qrDataUrl,
    canDownload: booking.status === 'confirmed',
  });
});

// GET /bookings/:id/ticket.pdf
const ticketPdf = asyncHandler(async (req, res) => {
  const booking = await loadOwnedBooking(req);
  if (!booking) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Booking not found' });
  }
  const isOwner = String(booking.user._id) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    return res.status(403).render('error', { title: 'Forbidden', statusCode: 403, message: 'This is not your booking.' });
  }
  if (booking.status !== 'confirmed') {
    return res.status(400).render('error', { title: 'Unavailable', statusCode: 400, message: 'Ticket is only available for confirmed bookings.' });
  }

  const qrBuffer = await QRCode.toBuffer(verifyUrl(req, booking._id), { margin: 1, width: 240 });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ticket-${ref(booking._id)}.pdf"`);

  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.pipe(res);

  const brand = '#7c5cff';
  // Header band
  doc.rect(0, 0, doc.page.width, 120).fill(brand);
  doc.fillColor('#ffffff').fontSize(26).font('Helvetica-Bold').text('EVENTIFY', 50, 40);
  doc.fontSize(12).font('Helvetica').text('E-Ticket / Booking Confirmation', 50, 74);

  doc.fillColor('#111111').moveDown(4);
  const ev = booking.event || {};
  doc.font('Helvetica-Bold').fontSize(20).text(ev.title || 'Event', 50, 150);
  doc.moveDown(0.6);

  const line = (label, value) => {
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#555').text(label, { continued: true });
    doc.font('Helvetica').fillColor('#111').text('  ' + value);
    doc.moveDown(0.3);
  };
  const dt = (d) => (d ? new Date(d).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

  line('Booking Ref:', ref(booking._id));
  line('Name:', booking.user?.name || '—');
  line('Venue:', ev.venue || '—');
  line('Starts:', dt(ev.startsAt));
  line('Ends:', dt(ev.endsAt));
  line('Seats:', String(booking.seats));
  line('Amount:', `${booking.currency || 'INR'} ${Number(booking.totalPrice).toFixed(2)}`);
  line('Payment:', booking.paymentStatus);
  line('Status:', booking.status);

  // QR on the right
  doc.image(qrBuffer, doc.page.width - 210, 150, { width: 160 });
  doc.font('Helvetica').fontSize(9).fillColor('#777')
    .text('Scan at entry to verify', doc.page.width - 210, 318, { width: 160, align: 'center' });

  doc.fontSize(9).fillColor('#999')
    .text('This ticket is valid for the seats listed above. Present it at the venue entrance.', 50, doc.page.height - 90, { width: doc.page.width - 100 });

  doc.end();
});

// GET /verify/:id  (public gate-scan page)
const verify = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).render('verify', { title: 'Invalid ticket', valid: false, message: 'Ticket reference is invalid.' });
  }
  const booking = await Booking.findById(req.params.id).populate('event', 'title venue startsAt').lean();
  if (!booking) {
    return res.status(404).render('verify', { title: 'Invalid ticket', valid: false, message: 'No booking found for this code.' });
  }
  const valid = booking.status === 'confirmed';
  res.render('verify', {
    title: valid ? 'Valid ticket' : 'Ticket not valid',
    valid,
    booking,
    reference: ref(booking._id),
    message: valid ? 'This ticket is confirmed and valid for entry.' : `This ticket is ${booking.status}.`,
  });
});

module.exports = { confirmation, ticketPdf, verify };
