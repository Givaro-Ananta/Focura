import { createApiHandler } from "../../../server/api-handler.js";
import { focura } from "../../../server/auth.js";

const handle = createApiHandler({ focura });

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
