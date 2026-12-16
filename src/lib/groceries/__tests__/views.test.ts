import { describe, expect, it } from "vitest";
import { EMPTY_GROCERIES, NOT_SOLD, type Groceries, type Item } from "../types";
import { fileAllRows, filingChoice, homeGroups, matchItems, pastedChunks, pastedLines, sameName, shopView } from "../views";

const item = (id: string, name: string, status: Item["status"] = "have", is_one_off = false): Item => ({
  id,
  name,
  note: null,
  amount: null,
  status,
  is_one_off,
  needed_by: null,
  needed_at: null,
  created_at: "",
  updated_at: "",
});

const data: Groceries = {
  ...EMPTY_GROCERIES,
  items: [
    item("milk", "Milk", "need"),
    item("eggs", "Eggs"),
    item("sponge", "Sponges", "need"),
    item("bin", "Bin bags"),
    item("candles", "Birthday candles", "need", true),
    item("apples", "Apples", "need"),
  ],
  places: [
    { id: "pantry", name: "Pantry", position: 1 },
    { id: "fridge", name: "Fridge", position: 0 },
    { id: "bath", name: "Bathroom", position: 2 },
    { id: "other", name: "Other", position: 3 },
  ],
  itemPlaces: [
    { item_id: "milk", place_id: "fridge" },
    { item_id: "eggs", place_id: "fridge" },
    { item_id: "sponge", place_id: "pantry" },
    { item_id: "sponge", place_id: "bath" },
  ],
  stores: [{ id: "tesco", name: "Tesco", position: 0 }],
  aisles: [
    { id: "dairy", store_id: "tesco", name: "Dairy", position: 1 },
    { id: "fruit", store_id: "tesco", name: "Fruit & veg", position: 0 },
  ],
  itemAisles: [
    { item_id: "milk", store_id: "tesco", aisle_id: "dairy" },
    { item_id: "apples", store_id: "tesco", aisle_id: "fruit" },
  ],
};

const names = (items: Item[]) => items.map((i) => i.name);

describe("homeGroups", () => {
  it("lists the items we run out of most often first, then by name", () => {
    const counted: Groceries = {
      ...data,
      items: data.items.map((i) => (i.id === "milk" ? { ...i, times_needed: 5 } : i.id === "eggs" ? { ...i, times_needed: 2 } : i)),
      itemPlaces: [...data.itemPlaces, { item_id: "bin", place_id: "fridge" }],
    };
    const fridge = (groups: ReturnType<typeof homeGroups>) => names(groups.find((g) => g.key === "fridge")!.items);
    expect(fridge(homeGroups(counted, false))).toEqual(["Milk", "Eggs", "Bin bags"]);
    // Pinned counts win over the live ones; items they don't know use their own.
    expect(fridge(homeGroups(counted, false, new Map([["milk", 0], ["eggs", 1]])))).toEqual(["Eggs", "Bin bags", "Milk"]);
  });

  it("groups by place in order, repeats items in several places, puts unplaced items under Other", () => {
    const groups = homeGroups({ ...data, places: [...data.places, { id: "fruit", name: "Fruit", position: -1 }] }, false);
    expect(groups.map((g) => [g.title, names(g.items)])).toEqual([
      ["Fruit", []],
      ["Fridge", ["Eggs", "Milk"]],
      ["Pantry", ["Sponges"]],
      ["Bathroom", ["Sponges"]],
      ["Other", ["Apples", "Bin bags"]],
      ["One-offs", ["Birthday candles"]],
    ]);
  });

  it("still lists unplaced items under Other when there is no Other place", () => {
    const groups = homeGroups({ ...data, places: data.places.filter((p) => p.name !== "Other") }, false);
    expect(groups.find((g) => g.title === "Other")?.items.map((i) => i.name)).toEqual(["Apples", "Bin bags"]);
  });

  it("shows only what we need, dropping empty groups", () => {
    const groups = homeGroups(data, true);
    expect(groups.map((g) => [g.title, names(g.items)])).toEqual([
      ["Fridge", ["Milk"]],
      ["Pantry", ["Sponges"]],
      ["Bathroom", ["Sponges"]],
      ["Other", ["Apples"]],
      ["One-offs", ["Birthday candles"]],
    ]);
  });
});

describe("shopView", () => {
  it("lists only needed items, by aisle in walking order", () => {
    const view = shopView(data, "tesco");
    expect(names(view.oneOffs)).toEqual(["Birthday candles"]);
    expect(names(view.unsorted)).toEqual(["Sponges"]);
    expect(view.aisles.map((a) => [a.aisle.name, names(a.items)])).toEqual([
      ["Fruit & veg", ["Apples"]],
      ["Dairy", ["Milk"]],
    ]);
  });

  it("leaves out items not sold at the supermarket, listing them separately", () => {
    const view = shopView({ ...data, itemAisles: [...data.itemAisles, { item_id: "sponge", store_id: "tesco", aisle_id: null }] }, "tesco");
    expect(names(view.unsorted)).toEqual([]);
    expect(names(view.notSold)).toEqual(["Sponges"]);
    expect(view.aisles.flatMap((a) => names(a.items))).not.toContain("Sponges");
  });

  it("treats every item as unsorted in a supermarket without filings", () => {
    const view = shopView(data, "lidl");
    expect(names(view.unsorted)).toEqual(["Apples", "Milk", "Sponges"]);
    expect(view.aisles).toEqual([]);
  });
});

/** The test data plus a chemist (a specialist shop) that sells only sponges. */
const withChemist: Groceries = {
  ...data,
  stores: [...data.stores, { id: "chemist", name: "Chemist", position: 1, kind: "shop" }],
  aisles: [...data.aisles, { id: "chemist-sold", store_id: "chemist", name: "Sold here", position: 0 }],
  itemAisles: [
    ...data.itemAisles,
    { item_id: "sponge", store_id: "chemist", aisle_id: "chemist-sold" },
    { item_id: "milk", store_id: "chemist", aisle_id: null },
  ],
};

describe("shopView at a specialist shop", () => {
  it("lists what it sells in one list, and everything else, filed or not, as not sold", () => {
    const view = shopView(withChemist, "chemist");
    expect(view.aisles.map((a) => [a.aisle.id, names(a.items)])).toEqual([["chemist-sold", ["Sponges"]]]);
    expect(names(view.unsorted)).toEqual([]);
    expect(names(view.notSold)).toEqual(["Apples", "Milk"]);
    expect(names(view.oneOffs)).toEqual(["Birthday candles"]);
  });

  it("leaves supermarkets as they were", () => {
    expect(shopView(withChemist, "tesco")).toEqual(shopView(data, "tesco"));
  });
});

describe("filingChoice", () => {
  it("gives a supermarket's aisle, not sold, or not sorted yet", () => {
    const d = { ...withChemist, itemAisles: [...withChemist.itemAisles, { item_id: "eggs", store_id: "tesco", aisle_id: null }] };
    expect(filingChoice(d, "milk", "tesco")).toBe("dairy");
    expect(filingChoice(d, "eggs", "tesco")).toBe(NOT_SOLD);
    expect(filingChoice(d, "bin", "tesco")).toBe("");
  });

  it("gives a specialist shop's aisle when sold there, and not sold otherwise, new items included", () => {
    expect(filingChoice(withChemist, "sponge", "chemist")).toBe("chemist-sold");
    expect(filingChoice(withChemist, "milk", "chemist")).toBe(NOT_SOLD);
    expect(filingChoice(withChemist, "bin", "chemist")).toBe(NOT_SOLD);
  });
});

describe("fileAllRows", () => {
  it("marks only unsorted regular items as not sold by default", () => {
    expect(fileAllRows(data, "tesco", null, false)).toEqual([
      { item_id: "eggs", store_id: "tesco", aisle_id: null },
      { item_id: "sponge", store_id: "tesco", aisle_id: null },
      { item_id: "bin", store_id: "tesco", aisle_id: null },
    ]);
  });

  it("files every regular item under the aisle when replacing, leaving one-offs out", () => {
    const rows = fileAllRows(data, "tesco", "dairy", true);
    expect(rows.map((r) => r.item_id)).toEqual(["milk", "eggs", "sponge", "bin", "apples"]);
    expect(rows.every((r) => r.aisle_id === "dairy" && r.store_id === "tesco")).toBe(true);
  });

  it("ignores filings at other supermarkets", () => {
    const other = { ...data, itemAisles: [{ item_id: "eggs", store_id: "boots", aisle_id: null }] };
    expect(fileAllRows(other, "tesco", null, false)).toHaveLength(5);
  });
});

describe("matchItems", () => {
  it("finds items containing every word, names starting with the query first", () => {
    const items = [item("1", "Oat milk"), item("2", "Milk"), item("3", "Milk chocolate"), item("4", "Eggs")];
    expect(names(matchItems(items, "milk"))).toEqual(["Milk", "Milk chocolate", "Oat milk"]);
    expect(names(matchItems(items, "oat MILK"))).toEqual(["Oat milk"]);
    expect(matchItems(items, "  ")).toEqual([]);
  });

  it("ignores accents", () => {
    expect(names(matchItems([item("1", "Caffè")], "caffe"))).toEqual(["Caffè"]);
  });
});

describe("sameName", () => {
  it("ignores case, accents and surrounding spaces", () => {
    expect(sameName(" Caffè ", "caffe")).toBe(true);
    expect(sameName("Milk", "Oat milk")).toBe(false);
  });
});

describe("pastedLines", () => {
  it("drops checkboxes, bullets and empty lines", () => {
    const text = "Fridge\n- [ ] Milk\n- [x] Eggs\n\n☐ Butter\n✓ Jam\n• Bread\n* Washing-up liquid\n  Pasta  \n";
    expect(pastedLines(text)).toEqual(["Fridge", "Milk", "Eggs", "Butter", "Jam", "Bread", "Washing-up liquid", "Pasta"]);
  });

  it("keeps hyphens inside names", () => {
    expect(pastedLines("Washing-up liquid")).toEqual(["Washing-up liquid"]);
  });
});

describe("pastedChunks", () => {
  const section = (title: string, n: number) => [title, ...Array.from({ length: n }, (_, i) => `* ${title} ${i + 1}`)].join("\n");

  it("keeps sections whole, cutting only at blank lines", () => {
    const text = [section("Fruit", 30), section("Meat", 30), section("Pasta", 30)].join("\n\n\n");
    const chunks = pastedChunks(text, 80);
    expect(chunks.map((c) => c.length)).toEqual([62, 31]);
    expect(chunks[1][0]).toBe("Pasta");
  });

  it("splits a section longer than the limit, repeating its heading", () => {
    const chunks = pastedChunks(section("Spices", 99), 40);
    expect(chunks.map((c) => c.length)).toEqual([40, 40, 22]);
    expect(chunks.map((c) => c[0])).toEqual(["Spices", "Spices", "Spices"]);
    expect(chunks.flat().filter((l) => l !== "Spices")).toHaveLength(99);
  });

  it("keeps items after a blank line inside a section with their heading", () => {
    const text = `${section("Fruit", 60)}\n\n${section("Meat", 20)}\n\n* Nduja\n\n* Bottarga\n\n${section("Pasta", 20)}`;
    const chunks = pastedChunks(text, 80);
    expect(chunks.map((c) => c.length)).toEqual([61, 44]);
    expect(chunks[1].slice(0, 1)).toEqual(["Meat"]);
    expect(chunks[1]).toContain("Bottarga");
  });

  it("returns nothing for an empty paste", () => {
    expect(pastedChunks(" \n\n ")).toEqual([]);
  });
});
