import { createDdlReviewViewer } from './viewer.js';
import example from './sample.sql?raw';

const viewer = createDdlReviewViewer(document.querySelector('#app'));
viewer.setDDL({ sql: example });
