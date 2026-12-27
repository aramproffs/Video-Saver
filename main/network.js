// Whether downloads may use the network now (jobs.js). A computer: whenever there is one. Android swaps in
// mobile/web/host/network.js, where they may wait for Wi-Fi.
const { net } = require('electron');

module.exports = {
  online: () => net.isOnline(),
  held: () => false, // there is a network, but not the one they wait for
  waitsFor: () => 'Waiting for connection',
  onLost: () => () => {}, // cb(): called when a running download has to stop until it is back; returns what ends that
};
