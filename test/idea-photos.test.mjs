// Gift ideas get your own photo (kept, like a wish's Add a photo) and a size and color (migration 0060).
// The photo wins over the store's, also after a new link; Remove goes back to the store's; deleting the idea takes it.
// The person it's for never sees any of it.
import test from "node:test";
import assert from "node:assert/strict";
import { world } from "./harness.mjs";

const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z";

function family() {
  const w = world();
  const c = w.circle();
  const alexis = w.person("Alexis", { circle: c });
  const mike = w.person("Mike", { circle: c });
  const kendall = w.person("Kendall", { circle: c });
  w.household([alexis, mike]);
  return { w, alexis, mike, kendall };
}
const mineFor = async (w, who, subject, id) => (await w.api(who, "GET ideas", { subject })).ideas.find((i) => i.id === id);

test("Idea photo: kept, shown to the household, never to the person it's for", async () => {
  const { w, alexis, mike, kendall } = family();
  const { id } = await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Pottery class", photo: JPEG, size: "Two people", color: "Any" });
  const idea = await mineFor(w, alexis, kendall.id, id);
  assert.ok(idea.own_photo);
  assert.match(idea.image_url, new RegExp(`^/api/photo\\?d=${id}&v=`));
  assert.equal(idea.size, "Two people");
  assert.equal(idea.color, "Any");
  const theirs = (await w.api(mike, "GET list", { member: kendall.id })).suggestions.find((i) => i.id === id);
  assert.equal(theirs.image_url, idea.image_url);
  assert.equal(theirs.size, "Two people");
  const q = Object.fromEntries(new URL(idea.image_url, "https://x").searchParams);
  assert.equal((await w.call(mike, "GET photo", q)).status, 200);
  const own = await w.call(kendall, "GET list", { member: kendall.id });
  assert.ok(!JSON.stringify(own.body).includes(id));
});

test("Idea photo: wins over a new link, Remove goes back to the store's photo, absent leaves it alone", async () => {
  const { w, alexis, kendall } = family();
  const { id } = await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Scarf", url: "https://shop.example/scarf", image: "https://shop.example/scarf.png", photo: JPEG });
  await w.api(alexis, "POST idea/save", { id, title: "Scarf", url: "https://shop.example/other", image: "https://shop.example/other.png", size: "One size" });
  let idea = await mineFor(w, alexis, kendall.id, id);
  assert.ok(idea.own_photo, "a new link doesn't replace it");
  assert.equal(idea.size, "One size");
  await w.api(alexis, "POST idea/save", { id, title: "Scarf", url: "https://shop.example/other", image: "https://shop.example/other.png", photo: null });
  idea = await mineFor(w, alexis, kendall.id, id);
  assert.ok(!idea.own_photo);
  assert.equal(idea.image_url, "https://shop.example/other.png");
  assert.equal(idea.size, "One size", "size stays when not sent");
});

test("Idea photo: only real photos, only on your own ideas, and deleting the idea takes it", async () => {
  const { w, alexis, mike, kendall } = family();
  assert.equal((await w.call(alexis, "POST idea/save", { subjectId: kendall.id, title: "Mug", photo: "data:text/html;base64,PGgxPmhpPC9oMT4=" })).status, 400);
  const { id } = await w.api(alexis, "POST idea/save", { subjectId: kendall.id, title: "Mug", photo: JPEG });
  assert.equal((await w.call(mike, "POST idea/save", { id, title: "Mine now", photo: JPEG })).status, 404);
  await w.api(alexis, "POST idea/remove", { id });
  assert.equal(w.sql("SELECT COUNT(*) AS n FROM idea_photos")[0].n, 0);
  assert.equal((await w.call(alexis, "GET photo", { d: id })).status, 404);
});
