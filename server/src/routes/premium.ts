import { Router, Request, Response } from "express";
import { COIN_PASSES } from "../services/coins/catalog";

const router = Router();

/**
 * The old direct Razorpay premium plans are retired. There is exactly one
 * premium system now: buy coins (CCPayment), then redeem a coin pass.
 * Two price lists for the same thing only ever disagreed.
 */

// GET /api/premium/plans — the coin passes, the only premium on sale.
router.get("/plans", (_req: Request, res: Response) => {
  res.json({
    plans: COIN_PASSES.map((pass) => ({
      id: pass.id,
      name: pass.name,
      days: pass.days,
      costCoins: pass.cost,
      features: ["Gender filter", "Location filter", "Premium badge", "Priority matching"],
    })),
    note: "Premium is bought with coins. Buy coins, then redeem a pass.",
  });
});

const retired = (_req: Request, res: Response) => {
  res.status(410).json({
    error: "Direct premium plans are retired. Buy coins and redeem a coin pass instead.",
  });
};

// POST /api/premium/create-order, /verify — retired direct-plan checkout.
router.post("/create-order", retired);
router.post("/verify", retired);

export default router;
