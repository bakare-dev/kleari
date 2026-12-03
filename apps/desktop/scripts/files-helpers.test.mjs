// Tests for the Files page helpers: location filter and file-kind badges.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_LOCATIONS, filterByLocation, locationOf, locationsOf } from "../src/features/files/locationFilter.ts";
import { fileBadge } from "../src/features/files/fileBadge.ts";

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
