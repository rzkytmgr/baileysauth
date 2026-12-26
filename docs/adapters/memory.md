# Memory

`memory()` keeps everything in a `Map`. It needs no database, and everything is lost when the process stops, so use it for tests and experiments.

```typescript
import { memory, useAuthState } from "baileysauth";

const { state, saveCreds } = await useAuthState(memory(), { session: "test" });
```
