import { version } from '../package.json';
import { createDdlReviewViewer } from './viewer.js';
import example from './sample.sql?raw';
import subsystemExample from './subsystem-example.sql?raw';
import splitExample from './subsystem-split-example.sql?raw';
import transferExample from './subsystem-transfer-example.sql?raw';

document.title = `DDL Review v${version}`;
const examples = new Map([
  ['subsystems', subsystemExample],
  ['split', splitExample],
  ['proposals', splitExample + '\n' + transferExample],
]);
const requestedExample = new URLSearchParams(location.search).get('example');
const viewer = createDdlReviewViewer(document.querySelector('#app'));
viewer.setDDL({ sql: examples.get(requestedExample) ?? example });
