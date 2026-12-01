CREATE TABLE receipts (
  receipt_id integer PRIMARY KEY
);

CREATE TABLE stock (
  stock_id integer PRIMARY KEY
);

CREATE TABLE receipt_lines (
  receipt_id integer REFERENCES receipts(receipt_id),
  line_no integer NOT NULL,
  PRIMARY KEY (receipt_id, line_no)
);

CREATE TABLE shipments (
  shipment_id integer PRIMARY KEY
);

CREATE TABLE shipment_lines (
  shipment_id integer REFERENCES shipments(shipment_id),
  line_no integer NOT NULL,
  PRIMARY KEY (shipment_id, line_no)
);

CREATE TABLE products (
  product_id integer PRIMARY KEY
);

COMMENT ON TABLE receipts IS '{"localName":"入荷","subsystem":"入荷"}';
COMMENT ON TABLE stock IS '{"localName":"在庫","subsystem":"在庫"}';
COMMENT ON TABLE receipt_lines IS '{"localName":"入荷明細","subsystem":"在庫"}';
COMMENT ON TABLE shipments IS '{"localName":"出荷","subsystem":"出荷"}';
COMMENT ON TABLE shipment_lines IS '{"localName":"出荷明細","subsystem":"出荷明細管理"}';
COMMENT ON TABLE products IS '{"localName":"商品","subsystem":"商品"}';

COMMENT ON COLUMN receipts.receipt_id IS '{"localName":"入荷ID"}';
COMMENT ON COLUMN stock.stock_id IS '{"localName":"在庫ID"}';
COMMENT ON COLUMN receipt_lines.receipt_id IS '{"localName":"入荷ID"}';
COMMENT ON COLUMN receipt_lines.line_no IS '{"localName":"行番号"}';
COMMENT ON COLUMN shipments.shipment_id IS '{"localName":"出荷ID"}';
COMMENT ON COLUMN shipment_lines.shipment_id IS '{"localName":"出荷ID"}';
COMMENT ON COLUMN shipment_lines.line_no IS '{"localName":"行番号"}';
COMMENT ON COLUMN products.product_id IS '{"localName":"商品ID"}';
