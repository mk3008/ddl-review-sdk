CREATE TABLE orders (
  order_id integer PRIMARY KEY
);

CREATE TABLE order_lines (
  order_id integer REFERENCES orders(order_id),
  line_no integer NOT NULL,
  PRIMARY KEY (order_id, line_no)
);

CREATE TABLE invoices (
  invoice_id integer PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders(order_id)
);

CREATE TABLE invoice_lines (
  invoice_id integer REFERENCES invoices(invoice_id),
  line_no integer NOT NULL,
  PRIMARY KEY (invoice_id, line_no)
);

COMMENT ON TABLE orders IS '{"localName":"受注","subsystem":"販売"}';
COMMENT ON TABLE order_lines IS '{"localName":"受注明細","subsystem":"販売"}';
COMMENT ON TABLE invoices IS '{"localName":"請求","subsystem":"販売"}';
COMMENT ON TABLE invoice_lines IS '{"localName":"請求明細","subsystem":"販売"}';

COMMENT ON COLUMN orders.order_id IS '{"localName":"受注ID"}';
COMMENT ON COLUMN order_lines.order_id IS '{"localName":"受注ID"}';
COMMENT ON COLUMN order_lines.line_no IS '{"localName":"行番号"}';
COMMENT ON COLUMN invoices.invoice_id IS '{"localName":"請求ID"}';
COMMENT ON COLUMN invoices.order_id IS '{"localName":"受注ID"}';
COMMENT ON COLUMN invoice_lines.invoice_id IS '{"localName":"請求ID"}';
COMMENT ON COLUMN invoice_lines.line_no IS '{"localName":"行番号"}';
