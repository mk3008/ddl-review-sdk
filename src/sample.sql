CREATE SCHEMA booking;
CREATE SCHEMA service;

CREATE TABLE booking.rooms (
  id integer PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE booking.reservations (
  id integer PRIMARY KEY,
  room_id integer NOT NULL REFERENCES booking.rooms(id),
  guest_name text NOT NULL
);

CREATE TABLE service.attendants (
  id integer PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE service.requests (
  id integer PRIMARY KEY,
  reservation_id integer NOT NULL REFERENCES booking.reservations(id),
  attendant_id integer REFERENCES service.attendants(id),
  topic text NOT NULL
);

COMMENT ON TABLE booking.rooms IS
  '{"localName":"客室","comment":"宿泊予約を受け付ける客室。","sample":"青空の間","subsystem":"予約"}';
COMMENT ON TABLE booking.reservations IS
  '{"localName":"宿泊予約","sample":"予約 #101","subsystem":"予約"}';
COMMENT ON TABLE service.attendants IS
  '{"localName":"担当者","sample":"サンプル担当者","subsystem":"滞在サポート"}';
COMMENT ON TABLE service.requests IS
  '{"localName":"滞在中の依頼","comment":"宿泊予約にひも付く依頼。受付時点では担当者が未割当の場合がある。","sample":"追加のタオル","subsystem":"滞在サポート"}';

COMMENT ON COLUMN booking.rooms.id IS '{"localName":"客室ID","sample":12}';
COMMENT ON COLUMN booking.rooms.name IS '{"localName":"客室名","sample":"青空の間"}';
COMMENT ON COLUMN booking.reservations.id IS '{"localName":"宿泊予約ID","sample":101}';
COMMENT ON COLUMN booking.reservations.room_id IS '{"localName":"客室ID","sample":12}';
COMMENT ON COLUMN booking.reservations.guest_name IS '{"localName":"予約者名","sample":"サンプル予約者"}';
COMMENT ON COLUMN service.attendants.id IS '{"localName":"担当者ID","sample":21}';
COMMENT ON COLUMN service.attendants.name IS '{"localName":"担当者名","sample":"サンプル担当者"}';
COMMENT ON COLUMN service.requests.id IS '{"localName":"依頼ID","sample":1}';
COMMENT ON COLUMN service.requests.reservation_id IS
  '{"localName":"宿泊予約ID","comment":"この依頼を受けた元の宿泊予約。","sample":101}';
COMMENT ON COLUMN service.requests.attendant_id IS
  '{"localName":"担当者ID","comment":"依頼の担当者。未割当の場合は空欄。","sample":null}';
COMMENT ON COLUMN service.requests.topic IS '{"localName":"依頼内容","sample":"追加のタオル"}';
