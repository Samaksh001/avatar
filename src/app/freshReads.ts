const FOR_MS = 4000;
let until = 0;
export const askFresh = () => { until = Date.now() + FOR_MS; };
export const wantsFresh = () => Date.now() < until;
