import { Gzip } from "./gzip.js";
let gz;
onmessage = async ({ data: { id, op, args } }) => {
  try {
    let result;
    if (op === "load") gz = await Gzip.load(args[0]);
    else result = gz[op](...args);
    postMessage({ id, result });
  } catch (e) {
    postMessage({ id, error: String(e?.message ?? e) });
  }
};
