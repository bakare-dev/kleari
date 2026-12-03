// Tests for the Files page helpers: location filter and file-kind badges.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_LOCATIONS, filterByLocation, locationOf, locationsOf } from "../src/features/files/locationFilter.ts";
import { fileBadge } from "../src/features/files/fileBadge.ts";
import { allButKept, chooseKeeper, gainOf, isChoosable, isKept } from "../src/features/files/keeper.ts";

const photo = (id, bytes, selectable = true) => ({ id, bytes, selectable });
const similarGroup = { id: "g1", kind: "similar", reclaimable: 50, items: [photo("a", 100), photo("b", 30), photo("c", 20)] };

test("the largest (first) is kept until another is chosen", () => {
  const none = new Map();
  const [a, b] = similarGroup.items;
  assert.equal(isKept(similarGroup, a, none), true);
  assert.equal(isKept(similarGroup, b, none), false);
  assert.equal(isChoosable(similarGroup, a, none), false);
  assert.equal(isChoosable(similarGroup, b, none), true);
  assert.equal(gainOf(similarGroup, none), 50);
});

test("choosing another keeper frees the old one and unpicks the new one", () => {
  const [a, b] = similarGroup.items;
  const next = chooseKeeper(new Map(), new Set(["b", "c"]), similarGroup, "b");
  assert.equal(isKept(similarGroup, b, next.keepers), true);
  assert.equal(isKept(similarGroup, a, next.keepers), false);
  assert.equal(isChoosable(similarGroup, a, next.keepers), true);
  assert.equal(isChoosable(similarGroup, b, next.keepers), false);
  assert.deepEqual([...next.selection], ["c"]);
  assert.equal(gainOf(similarGroup, next.keepers), 120);
});

test("an unknown keeper changes nothing, and copies always keep their first", () => {
  const selection = new Set(["b"]);
  const unknown = chooseKeeper(new Map(), selection, similarGroup, "zzz");
  assert.equal(unknown.keepers.size, 0);
  assert.deepEqual([...unknown.selection], ["b"]);
  const copies = { ...similarGroup, kind: "copies" };
  const next = chooseKeeper(new Map(), selection, copies, "b");
  assert.equal(next.keepers.size, 0);
  assert.equal(isKept(copies, copies.items[0], new Map([["g1", "b"]])), true);
});

test("groups that keep nothing have no keeper", () => {
  const large = { ...similarGroup, kind: "large" };
  assert.equal(isKept(large, large.items[0], new Map()), false);
});

test("allButKept follows the chosen keeper and skips what can't be removed", () => {
  const group = { ...similarGroup, items: [...similarGroup.items, photo("d", 10, false)] };
  const shown = [{ group, items: group.items }];
  assert.deepEqual(allButKept(shown, new Map()), ["b", "c"]);
  assert.deepEqual(allButKept(shown, new Map([["g1", "b"]])), ["a", "c"]);
});

test("locationOf names the top-level folder under home", () => {
  assert.equal(locationOf("~/Downloads/Apps/x"), "Downloads");
  assert.equal(locationOf("~/Desktop"), "Desktop");
  assert.equal(locationOf("~/Movies/Trips"), "Movies");
});

test("locationOf puts odd or home-level places under Other", () => {
  assert.equal(locationOf("~"), "Other");
  assert.equal(locationOf("/Volumes/Backup/x"), "Other");
  assert.equal(locationOf(""), "Other");
  assert.equal(locationOf("~/.config/x"), "Other");
});

test("locationsOf lists the locations found, Other last", () => {
  const items = [{ location: "~/Movies" }, { location: "/x" }, { location: "~/Downloads/a" }, { location: "~/Movies/b" }];
  assert.deepEqual(locationsOf(items), ["Downloads", "Movies", "Other"]);
});

test("filterByLocation keeps all for All locations and matches otherwise", () => {
  const items = [{ location: "~/Movies" }, { location: "~/Downloads/a" }];
  assert.equal(filterByLocation(items, ALL_LOCATIONS).length, 2);
  assert.deepEqual(filterByLocation(items, "Movies"), [{ location: "~/Movies" }]);
});

test("fileBadge derives from the extension, ignoring case", () => {
  assert.equal(fileBadge("Setup.PKG"), "Installer");
  assert.equal(fileBadge("app.dmg"), "Disk image");
  assert.equal(fileBadge("os.iso"), "Disk image");
  for (const name of ["a.zip", "a.tar", "a.gz", "a.tgz", "a.7z", "a.rar", "a.xz", "a.tar.gz"]) {
    assert.equal(fileBadge(name), "Archive", name);
  }
  assert.equal(fileBadge("photo.jpg"), null);
  assert.equal(fileBadge("zip"), null);
  assert.equal(fileBadge(".zip"), null);
});
