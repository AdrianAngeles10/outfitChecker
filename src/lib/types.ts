export type ErrorCode =
  | "invalid_url" | "blocked" | "not_found" | "no_product"
  | "timeout" | "unreachable" | "rate_limited" | "bad_image";

/** Plain product facts, independent of how we obtained them. */
export type Product = {
  url: string;
  store: string;
  name: string;
  price: number | null;
  currency: string | null;
  images: string[];
};

/** What the browser receives: image addresses replaced by signed proxy paths. */
export type ClientProduct = Omit<Product, "images"> & { photos: string[] };
