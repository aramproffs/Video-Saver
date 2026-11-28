// After a download finishes: on desktop the file is already in the save folder, so nothing to do.
// Android swaps in mobile/web/host/publish.js, which moves it from app storage to Downloads.
module.exports = { publish: async () => {} };
