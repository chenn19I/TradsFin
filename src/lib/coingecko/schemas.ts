import { z } from "zod";

export const SimpleTokenPriceResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      token_prices: z.record(z.string(), z.string().nullable().optional()),
      h24_price_change_percentage: z
        .record(z.string(), z.string().nullable().optional())
        .optional(),
      h24_volume_usd: z
        .record(z.string(), z.string().nullable().optional())
        .optional(),
    }),
  }),
});

export const TokenInfoResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string().optional(),
      name: z.string().nullable().optional(),
      symbol: z.string().nullable().optional(),
      decimals: z.number().nullable().optional(),
      image_url: z.string().nullable().optional(),
      image: z
        .object({
          thumb: z.string().nullable().optional(),
          small: z.string().nullable().optional(),
          large: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
      gt_score: z.number().nullable().optional(),
      gt_verified: z.boolean().nullable().optional(),
      is_honeypot: z.union([z.boolean(), z.string()]).nullable().optional(),
      mint_authority: z.union([z.string(), z.boolean()]).nullable().optional(),
      freeze_authority: z.union([z.string(), z.boolean()]).nullable().optional(),
      holders: z
        .object({
          count: z.number().nullable().optional(),
          distribution_percentage: z
            .object({
              top_10: z.union([z.string(), z.number()]).nullable().optional(),
              "11_20": z.union([z.string(), z.number()]).nullable().optional(),
              "21_40": z.union([z.string(), z.number()]).nullable().optional(),
            })
            .nullable()
            .optional(),
        })
        .nullable()
        .optional(),
    }),
  }),
});

export const MultiTokensResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        address: z.string(),
        name: z.string().nullable().optional(),
        symbol: z.string().nullable().optional(),
        decimals: z.number().nullable().optional(),
        image_url: z.string().nullable().optional(),
        price_usd: z.string().nullable().optional(),
        fdv_usd: z.string().nullable().optional(),
        total_reserve_in_usd: z.string().nullable().optional(),
        volume_usd: z
          .object({
            h24: z.string().nullable().optional(),
          })
          .optional(),
      }),
    })
  ),
});

export const TokenPoolsResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        address: z.string(),
        name: z.string().optional(),
        reserve_in_usd: z.string().nullable().optional(),
        volume_usd: z
          .object({
            h24: z.string().nullable().optional(),
          })
          .optional(),
      }),
      relationships: z
        .object({
          base_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          quote_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          dex: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
        })
        .optional(),
    })
  ),
});

export const PoolOhlcvResponseSchema = z.object({
  data: z.object({
    attributes: z.object({
      ohlcv_list: z.array(
        z.tuple([
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
        ])
      ),
    }),
  }),
});

export const PoolTradesResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        tx_hash: z.string(),
        block_timestamp: z.string(),
        kind: z.string(),
        from_token_address: z.string().optional(),
        to_token_address: z.string().optional(),
        price_from_in_usd: z.string().nullable().optional(),
        price_to_in_usd: z.string().nullable().optional(),
        volume_in_usd: z.string().nullable().optional(),
      }),
    })
  ),
});

export const IncludedTokenSchema = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z
    .object({
      address: z.string().optional(),
      symbol: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
      image_url: z.string().nullable().optional(),
    })
    .passthrough(),
});

export const TrendingPoolsResponseSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        address: z.string(),
        name: z.string().optional(),
        base_token_price_usd: z.string().nullable().optional(),
        reserve_in_usd: z.string().nullable().optional(),
        pool_created_at: z.string().nullable().optional(),
        volume_usd: z
          .object({ h24: z.string().nullable().optional() })
          .optional(),
        price_change_percentage: z
          .object({ h24: z.string().nullable().optional() })
          .optional(),
        transactions: z
          .object({
            h24: z
              .object({
                buys: z.number().optional(),
                sells: z.number().optional(),
              })
              .optional(),
          })
          .optional(),
      }),
      relationships: z
        .object({
          base_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          quote_token: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
          dex: z
            .object({ data: z.object({ id: z.string() }).nullable() })
            .optional(),
        })
        .optional(),
    })
  ),
  included: z.array(IncludedTokenSchema).optional(),
});

export const AnalyzeRequestSchema = z.object({
  mode: z.enum(["auto", "demo", "live"]).default("auto"),
  presetId: z.string().max(64).optional(),
  walletAddress: z.string().max(64).optional(),
  manualHoldings: z
    .array(
      z.object({
        mint: z.string().min(32).max(48),
        amount: z.number().finite().positive().max(1e15),
        symbolHint: z.string().max(24).optional(),
      })
    )
    .max(50)
    .optional(),
  includeJupiterCheck: z.boolean().optional(),
});

export const PricesRequestSchema = z.object({
  mints: z.array(z.string().min(32).max(48)).min(1).max(50),
});
