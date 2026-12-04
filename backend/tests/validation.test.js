const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateBooking,
  isValidDate,
  isValidTime,
  normalizeTime
} = require('../server');

const validBooking = {
  ruangan_id: '1',
  tanggal: '2026-06-10',
  jam_mulai: '09:00',
  jam_selesai: '10:30',
  tujuan: 'rapat',
  jumlah_orang: '10',
  jumlah_meja: '2',
  jumlah_kursi: '10'
};

test('validateBooking menerima input valid dan menormalisasi nilai', () => {
  const result = validateBooking(validBooking);

  assert.equal(result.error, undefined);
  assert.equal(result.ruanganId, 1);
  assert.equal(result.jamMulai, '09:00:00');
  assert.equal(result.jamSelesai, '10:30:00');
  assert.equal(result.jumlahOrang, 10);
  assert.equal(result.jumlahMeja, 2);
  assert.equal(result.jumlahKursi, 10);
});

test('validateBooking menolak field wajib yang kosong', () => {
  const result = validateBooking({ ...validBooking, ruangan_id: '' });

  assert.equal(result.error, 'Semua field wajib diisi');
});

test('validateBooking menolak jam selesai tidak lebih besar dari jam mulai', () => {
  assert.equal(
    validateBooking({ ...validBooking, jam_selesai: '09:00' }).error,
    'Jam selesai harus lebih besar dari jam mulai'
  );
  assert.equal(
    validateBooking({ ...validBooking, jam_selesai: '08:00' }).error,
    'Jam selesai harus lebih besar dari jam mulai'
  );
});

test('validateBooking menolak tujuan di luar daftar', () => {
  assert.equal(
    validateBooking({ ...validBooking, tujuan: 'konser' }).error,
    'Tujuan harus rapat, kelas, atau seminar'
  );
});

test('validateBooking menolak jumlah orang/meja/kursi tidak valid', () => {
  assert.equal(
    validateBooking({ ...validBooking, jumlah_orang: '0' }).error,
    'Jumlah orang minimal 1'
  );
  assert.equal(
    validateBooking({ ...validBooking, jumlah_meja: '1.5' }).error,
    'Jumlah meja tidak valid'
  );
  assert.equal(
    validateBooking({ ...validBooking, jumlah_kursi: '-1' }).error,
    'Jumlah kursi tidak valid'
  );
});

test('isValidDate memvalidasi tanggal kalender sebenarnya', () => {
  assert.equal(isValidDate('2026-06-10'), true);
  assert.equal(isValidDate('2028-02-29'), true);
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(isValidDate('10-06-2026'), false);
  assert.equal(isValidDate('2026-6-1'), false);
});

test('isValidTime menerima format HH:MM dan HH:MM:SS yang valid', () => {
  assert.equal(isValidTime('00:00'), true);
  assert.equal(isValidTime('23:59'), true);
  assert.equal(isValidTime('09:30:15'), true);
  assert.equal(isValidTime('24:00'), false);
  assert.equal(isValidTime('9:00'), false);
  assert.equal(isValidTime('09:60'), false);
});

test('normalizeTime menambahkan detik hanya pada format HH:MM', () => {
  assert.equal(normalizeTime('09:00'), '09:00:00');
  assert.equal(normalizeTime('09:00:00'), '09:00:00');
});
