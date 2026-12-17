import { getProducts } from "@/lib/products-server";

// Keep the legacy URL without serving an unfiltered static copy of the catalog.
export async function GET() {
  return Response.json(await getProducts());
}
