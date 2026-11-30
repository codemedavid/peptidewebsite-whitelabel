import { fail, ok, readJson, withMobile } from "@/lib/mobile/http";
import { editOrder, getOrderEditView } from "@/lib/mobile/orders";

type Params = { params: Promise<{ id: string }> };

const NOT_FOUND = "This order isn't available. It may have been deleted.";

function cleanId(raw: string): string | null {
  return /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : null;
}

// GET /api/mobile/v1/orders/:id/edit → OrderEditView (the editor's raw data).
export async function GET(req: Request, { params }: Params) {
  return withMobile(req, { route: "orders/:id/edit", permission: "orders" }, async (ctx) => {
    const id = cleanId((await params).id);
    const view = id ? await getOrderEditView(ctx, id) : null;
    return view ? ok(view) : fail("not_found", NOT_FOUND);
  });
}

// POST /api/mobile/v1/orders/:id/edit  OrderEditRequest → OrderDetail
// Same engine as the website's editStorefrontOrderAction (lib/orders/order-edit.server).
export async function POST(req: Request, { params }: Params) {
  return withMobile(req, { route: "orders/:id/edit:post", permission: "orders" }, async (ctx) => {
    const id = cleanId((await params).id);
    const body = await readJson(req);
    if (!id) return fail("not_found", NOT_FOUND);
    if (!body) return fail("invalid_input", "Nothing to save.");
    const res = await editOrder(ctx, id, body);
    switch (res.kind) {
      case "ok":
        return ok(res.order);
      case "conflict":
        return fail("conflict", "This order was just updated by someone else. Review the latest version.", {
          current: res.current,
        });
      case "invalid":
        return fail("invalid_input", res.message);
      default:
        return fail("not_found", NOT_FOUND);
    }
  });
}
