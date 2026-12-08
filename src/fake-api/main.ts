import { startFakeApi } from "./server.js";

const port = Number(process.env.PORT ?? 4010);
const { url } = await startFakeApi(undefined, port);
console.log(`Fake ads API listening on ${url}  (made-up data only)`);
