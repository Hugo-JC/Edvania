import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireCsrf(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const session = req.auth?.session;
  if (!session) {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Sessão autenticada obrigatória.",
      },
    });
    return;
  }

  const headerToken = req.header("x-csrf-token");
  if (!headerToken || !safeTokenCompare(headerToken, session.csrfToken)) {
    res.status(403).json({
      error: {
        code: "CSRF_INVALID",
        message: "Token CSRF ausente ou inválido.",
      },
    });
    return;
  }

  next();
}
