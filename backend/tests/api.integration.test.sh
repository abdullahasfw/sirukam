#!/usr/bin/env bash
set -u

# Integration test API SIRUKAM.
# Prasyarat: backend berjalan dan database sudah diimport dari database.sql
# (gunakan database test yang masih bersih agar hasil deterministik).
#
# Contoh:
#   BASE_URL=http://127.0.0.1:5055/api bash backend/tests/api.integration.test.sh

BASE=${BASE_URL:-http://127.0.0.1:5055/api}
SUFFIX="$(date +%s)_$$"
USERNAME="teststaf_${SUFFIX}"
PASSWORD="teststaf_${SUFFIX}"

pass=0
fail=0
LAST_ID=""

req() {
  curl -s -w '\n%{http_code}' "$@"
}

split() {
  CODE=$(printf '%s' "$1" | tail -n1)
  BODY=$(printf '%s' "$1" | sed '$d')
}

check() {
  local name="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    echo "PASS $name"
    pass=$((pass + 1))
  else
    echo "FAIL $name (expected '$expected', got '$actual')"
    fail=$((fail + 1))
  fi
}

check_json() {
  local name="$1" expected="$2" actual="$3"
  check "$name" "$expected" "$actual"
}

create_draft() {
  local name="$1" room="$2" date="$3" start="$4" end="$5" token="$6"

  split "$(req -X POST "$BASE/peminjaman" \
    -H "Authorization: Bearer $token" \
    -H 'Content-Type: application/json' \
    -d "{\"ruangan_id\":$room,\"tanggal\":\"$date\",\"jam_mulai\":\"$start\",\"jam_selesai\":\"$end\",\"tujuan\":\"rapat\",\"jumlah_orang\":10,\"jumlah_meja\":2,\"jumlah_kursi\":10}")"

  check "$name" 200 "$CODE"
  LAST_ID=$(printf '%s' "$BODY" | jq -r '.id')
}

submit_booking() {
  local name="$1" id="$2" token="$3" expected="$4"

  split "$(req -X PUT "$BASE/peminjaman/$id/ajukan" -H "Authorization: Bearer $token")"
  check "$name" "$expected" "$CODE"
}

# ==================== Autentikasi ====================
split "$(req -X POST "$BASE/login" -H 'Content-Type: application/json' -d '{"username":"admin","password":"admin"}')"
check "admin login" 200 "$CODE"
ADMIN_TOKEN=$(printf '%s' "$BODY" | jq -r '.token')
check_json "admin role" "admin" "$(printf '%s' "$BODY" | jq -r '.role')"

split "$(req -X POST "$BASE/login" -H 'Content-Type: application/json' -d '{"username":"budi","password":"budi"}')"
check "pemohon login" 200 "$CODE"
BUDI_TOKEN=$(printf '%s' "$BODY" | jq -r '.token')

split "$(req -X POST "$BASE/login" -H 'Content-Type: application/json' -d '{"username":"budi","password":"salah"}')"
check "wrong password rejected" 401 "$CODE"

split "$(req -X POST "$BASE/register" -H 'Content-Type: application/json' -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\",\"kategori\":\"staf\",\"role\":\"admin\"}")"
check "register ignores role injection" 200 "$CODE"

split "$(req -X POST "$BASE/login" -H 'Content-Type: application/json' -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}")"
check "new pemohon login" 200 "$CODE"
NEW_TOKEN=$(printf '%s' "$BODY" | jq -r '.token')
check_json "new user role is pemohon" "pemohon" "$(printf '%s' "$BODY" | jq -r '.role')"
check_json "new user category stored" "staf" "$(printf '%s' "$BODY" | jq -r '.kategori')"

split "$(req -X POST "$BASE/register" -H 'Content-Type: application/json' -d "{\"username\":\"$USERNAME\",\"password\":\"$PASSWORD\"}")"
check "duplicate username rejected" 400 "$CODE"

split "$(req -X POST "$BASE/register" -H 'Content-Type: application/json' -d "{\"username\":\"badcat_$SUFFIX\",\"password\":\"x\",\"kategori\":\"dosen\"}")"
check "invalid category rejected" 400 "$CODE"

split "$(req "$BASE/peminjaman")"
check "unauthenticated endpoint rejected" 401 "$CODE"

# ==================== Draft dan timeslot ====================
D1=2027-01-10
create_draft "create draft A" 1 "$D1" 09:00 10:00 "$BUDI_TOKEN"
A_ID=$LAST_ID

create_draft "overlapping draft allowed" 1 "$D1" 09:30 10:30 "$BUDI_TOKEN"
B_ID=$LAST_ID

submit_booking "submit draft A" "$A_ID" "$BUDI_TOKEN" 200
submit_booking "overlapping submit rejected" "$B_ID" "$BUDI_TOKEN" 400

split "$(req -X PUT "$BASE/peminjaman/$A_ID" -H "Authorization: Bearer $BUDI_TOKEN" -H 'Content-Type: application/json' -d "{\"ruangan_id\":1,\"tanggal\":\"$D1\",\"jam_mulai\":\"10:00\",\"jam_selesai\":\"11:00\",\"tujuan\":\"rapat\",\"jumlah_orang\":10,\"jumlah_meja\":2,\"jumlah_kursi\":10}")"
check "submitted booking cannot be edited" 404 "$CODE"

split "$(req -X DELETE "$BASE/peminjaman/$A_ID" -H "Authorization: Bearer $BUDI_TOKEN")"
check "submitted booking cannot be deleted" 404 "$CODE"

create_draft "create adjacent draft C" 1 "$D1" 10:00 11:00 "$BUDI_TOKEN"
C_ID=$LAST_ID
submit_booking "adjacent schedule allowed" "$C_ID" "$BUDI_TOKEN" 200

create_draft "create editable draft" 6 "$D1" 13:00 14:00 "$BUDI_TOKEN"
EDIT_ID=$LAST_ID
split "$(req -X PUT "$BASE/peminjaman/$EDIT_ID" -H "Authorization: Bearer $BUDI_TOKEN" -H 'Content-Type: application/json' -d "{\"ruangan_id\":6,\"tanggal\":\"$D1\",\"jam_mulai\":\"14:00\",\"jam_selesai\":\"15:00\",\"tujuan\":\"kelas\",\"jumlah_orang\":20,\"jumlah_meja\":3,\"jumlah_kursi\":20}")"
check "draft can be edited" 200 "$CODE"
split "$(req -X DELETE "$BASE/peminjaman/$EDIT_ID" -H "Authorization: Bearer $BUDI_TOKEN")"
check "draft can be deleted" 200 "$CODE"

split "$(req -X POST "$BASE/peminjaman" -H "Authorization: Bearer $BUDI_TOKEN" -H 'Content-Type: application/json' -d "{\"ruangan_id\":1,\"tanggal\":\"$D1\",\"jam_mulai\":\"11:00\",\"jam_selesai\":\"10:00\",\"tujuan\":\"rapat\",\"jumlah_orang\":10,\"jumlah_meja\":2,\"jumlah_kursi\":10}")"
check "end time before start rejected" 400 "$CODE"

split "$(req -X POST "$BASE/peminjaman" -H "Authorization: Bearer $BUDI_TOKEN" -H 'Content-Type: application/json' -d "{\"ruangan_id\":1,\"tanggal\":\"2027-02-31\",\"jam_mulai\":\"09:00\",\"jam_selesai\":\"10:00\",\"tujuan\":\"rapat\",\"jumlah_orang\":10,\"jumlah_meja\":2,\"jumlah_kursi\":10}")"
check "invalid calendar date rejected" 400 "$CODE"

split "$(req -X POST "$BASE/peminjaman" -H "Authorization: Bearer $BUDI_TOKEN" -H 'Content-Type: application/json' -d "{\"ruangan_id\":1,\"tanggal\":\"$D1\",\"jam_mulai\":\"15:00\",\"jam_selesai\":\"16:00\",\"tujuan\":\"rapat\",\"jumlah_orang\":999,\"jumlah_meja\":2,\"jumlah_kursi\":10}")"
check "capacity exceeded rejected" 400 "$CODE"

# Draft tidak memblokir ruangan.
D2=2027-01-11
create_draft "create draft that must not block" 3 "$D2" 09:00 10:00 "$BUDI_TOKEN"
split "$(req "$BASE/ruangan/available?tanggal=$D2&jam_mulai=09:00&jam_selesai=10:00" -H "Authorization: Bearer $BUDI_TOKEN")"
check "available rooms request" 200 "$CODE"
check_json "draft does not block room" "false" "$(printf '%s' "$BODY" | jq -r '.[] | select(.id==3) | .isBooked')"

split "$(req "$BASE/ruangan/available?tanggal=$D1&jam_mulai=09:00&jam_selesai=10:00" -H "Authorization: Bearer $BUDI_TOKEN")"
check_json "active booking blocks room" "true" "$(printf '%s' "$BODY" | jq -r '.[] | select(.id==1) | .isBooked')"

split "$(req "$BASE/ruangan/available?tanggal=$D1&exclude_id=abc" -H "Authorization: Bearer $BUDI_TOKEN")"
check "invalid exclude_id rejected" 400 "$CODE"

# ==================== Reject dan approve ====================
D3=2027-01-12
create_draft "create booking to reject" 2 "$D3" 09:00 10:00 "$BUDI_TOKEN"
REJECT_ID=$LAST_ID
submit_booking "submit booking to reject" "$REJECT_ID" "$BUDI_TOKEN" 200

split "$(req -X PUT "$BASE/peminjaman/$REJECT_ID/reject" -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{"alasan":"   "}')"
check "reject without reason rejected" 400 "$CODE"

split "$(req -X PUT "$BASE/peminjaman/$REJECT_ID/reject" -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{"alasan":"Ruangan dipakai kegiatan fakultas"}')"
check "reject with reason" 200 "$CODE"

split "$(req "$BASE/peminjaman/$REJECT_ID" -H "Authorization: Bearer $BUDI_TOKEN")"
check_json "rejection reason visible to pemohon" "Ruangan dipakai kegiatan fakultas" "$(printf '%s' "$BODY" | jq -r '.alasan_penolakan')"
check_json "rejected status stored" "ditolak" "$(printf '%s' "$BODY" | jq -r '.status')"

D4=2027-01-13
create_draft "create booking to approve" 4 "$D4" 09:00 10:00 "$BUDI_TOKEN"
APPROVE_ID=$LAST_ID
submit_booking "submit booking to approve" "$APPROVE_ID" "$BUDI_TOKEN" 200

split "$(req -X PUT "$BASE/peminjaman/$APPROVE_ID/approve" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "admin approve" 200 "$CODE"

split "$(req "$BASE/peminjaman/$APPROVE_ID" -H "Authorization: Bearer $ADMIN_TOKEN")"
check_json "approved status stored" "disetujui" "$(printf '%s' "$BODY" | jq -r '.status')"

split "$(req -X PUT "$BASE/peminjaman/$APPROVE_ID/approve" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "double approve rejected" 404 "$CODE"

# ==================== Hak akses dan laporan ====================
split "$(req "$BASE/admin/peminjaman" -H "Authorization: Bearer $BUDI_TOKEN")"
check "pemohon cannot access admin report" 403 "$CODE"

split "$(req "$BASE/peminjaman/$APPROVE_ID" -H "Authorization: Bearer $NEW_TOKEN")"
check "pemohon cannot read other user booking" 404 "$CODE"

split "$(req "$BASE/peminjaman/$APPROVE_ID" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "admin can read any booking" 200 "$CODE"

split "$(req "$BASE/admin/peminjaman?tanggal=$D4&ruangan_id=4&status=disetujui" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "admin filtered report" 200 "$CODE"
check_json "filtered report contains booking" "$APPROVE_ID" "$(printf '%s' "$BODY" | jq -r '.[] | select(.id=='"$APPROVE_ID"') | .id')"

split "$(req "$BASE/admin/peminjaman?status=ngawur" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "invalid status filter rejected" 400 "$CODE"

split "$(req "$BASE/admin/peminjaman?ruangan_id=abc" -H "Authorization: Bearer $ADMIN_TOKEN")"
check "invalid room filter rejected" 400 "$CODE"

# ==================== Race condition submit bersamaan ====================
D6=2027-02-01
create_draft "create race draft 1" 8 "$D6" 09:00 10:00 "$BUDI_TOKEN"
RACE1_ID=$LAST_ID
create_draft "create race draft 2" 8 "$D6" 09:00 10:00 "$BUDI_TOKEN"
RACE2_ID=$LAST_ID

curl -s -o /tmp/sirukam-race-1.json -w '%{http_code}' -X PUT "$BASE/peminjaman/$RACE1_ID/ajukan" -H "Authorization: Bearer $BUDI_TOKEN" > /tmp/sirukam-race-1.code &
PID1=$!
curl -s -o /tmp/sirukam-race-2.json -w '%{http_code}' -X PUT "$BASE/peminjaman/$RACE2_ID/ajukan" -H "Authorization: Bearer $BUDI_TOKEN" > /tmp/sirukam-race-2.code &
PID2=$!
wait "$PID1"
wait "$PID2"

RACE_CODE_1=$(cat /tmp/sirukam-race-1.code)
RACE_CODE_2=$(cat /tmp/sirukam-race-2.code)
RACE_CODES="${RACE_CODE_1}${RACE_CODE_2}"

if [ "$RACE_CODES" = "200400" ] || [ "$RACE_CODES" = "400200" ]; then
  echo "PASS concurrent submit allows exactly one booking"
  pass=$((pass + 1))
else
  echo "FAIL concurrent submit (codes: $RACE_CODE_1, $RACE_CODE_2)"
  fail=$((fail + 1))
fi

echo "----------------------------------------"
echo "PASSED: $pass  FAILED: $fail"
[ "$fail" -eq 0 ]
