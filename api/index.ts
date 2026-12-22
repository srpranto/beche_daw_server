import { app } from "../src/app.js";

export default function handler(req: any, res: any) {
  try {
    return app(req, res, (err: unknown) => {
      if (err) {
        console.error("Unhandled server error:", err);
        if (!res.headersSent) {
          res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
        }
      }
    });
  } catch (err) {
    console.error("Server invocation error:", err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
    }
  }
}
