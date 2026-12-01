import { version } from '../package.json';
import { createDdlReviewViewer } from './viewer.js';
import example from './sample.sql?raw';
import subsystemExample from './subsystem-example.sql?raw';

document.title = `DDL Review v${version}`;
const showSubsystems = new URLSearchParams(location.search).get('example') === 'subsystems';
const viewer = createDdlReviewViewer(document.querySelector('#app'), { subsystemSuggestions: showSubsystems });
viewer.setDDL({ sql: showSubsystems ? subsystemExample : example });
