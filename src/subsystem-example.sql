CREATE TABLE orders (
  order_id integer PRIMARY KEY
);

CREATE TABLE shipments (
  shipment_id integer PRIMARY KEY
);

CREATE TABLE products (
  product_id integer PRIMARY KEY
);

CREATE TABLE order_lines (
  order_id integer REFERENCES orders(order_id),
  line_no integer NOT NULL,
  product_id integer NOT NULL REFERENCES products(product_id),
  PRIMARY KEY (order_id, line_no)
);

CREATE TABLE shipment_lines (
  shipment_id integer REFERENCES shipments(shipment_id),
  line_no integer NOT NULL,
  product_id integer NOT NULL REFERENCES products(product_id),
  PRIMARY KEY (shipment_id, line_no)
);

COMMENT ON TABLE orders IS '{"localName":"受注","subsystem":"受注"}';
COMMENT ON TABLE shipments IS '{"localName":"出荷","subsystem":"出荷"}';
COMMENT ON TABLE products IS '{"localName":"商品"}';
COMMENT ON TABLE order_lines IS '{"localName":"受注明細"}';
COMMENT ON TABLE shipment_lines IS '{"localName":"出荷明細"}';

COMMENT ON COLUMN orders.order_id IS '{"localName":"受注ID"}';
COMMENT ON COLUMN shipments.shipment_id IS '{"localName":"出荷ID"}';
COMMENT ON COLUMN products.product_id IS '{"localName":"商品ID"}';
COMMENT ON COLUMN order_lines.order_id IS '{"localName":"受注ID"}';
COMMENT ON COLUMN order_lines.line_no IS '{"localName":"行番号"}';
COMMENT ON COLUMN order_lines.product_id IS '{"localName":"商品ID"}';
COMMENT ON COLUMN shipment_lines.shipment_id IS '{"localName":"出荷ID"}';
COMMENT ON COLUMN shipment_lines.line_no IS '{"localName":"行番号"}';
COMMENT ON COLUMN shipment_lines.product_id IS '{"localName":"商品ID"}';
