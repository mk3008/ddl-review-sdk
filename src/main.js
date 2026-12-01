import { version } from '../package.json';
import { createDdlReviewViewer } from './viewer.js';
import example from './sample.sql?raw';

document.title = `DDL Review v${version}`;
const viewer = createDdlReviewViewer(document.querySelector('#app'));
viewer.setDDL({ sql: example });
