import { test } from "node:test";
import assert from "node:assert/strict";
import { createOrganizationsRepository } from "../src/repositories/organizations.repository.js";

// The seed skips members whose character is not in the database, so the JSON mode must not count them either:
// both modes give the same MemberCount / CurrentMemberCount (checked against Postgres in the integration tests).
const document = {
    Characters: [{ id: "sabo" }, { id: "monkey-d-luffy" }],
    Organizations: [
        {
            id: "revolutionary-army",
            Name: "Revolutionary Army",
            Kind: "organization",
            DebutChapter: 100,
            Members: [
                { CharacterId: "sabo", Current: true },
                { CharacterId: "monkey-d-luffy", Current: false },
                { CharacterId: "not-in-the-document", Current: true },
            ],
        },
    ],
};
const repository = createOrganizationsRepository({ read: async () => document });

test("JSON organizations repository does not count members whose character is not in the document", async () => {
    const [army] = await repository.findAll();
    assert.equal(army.MemberCount, 2);
    assert.equal(army.CurrentMemberCount, 1);
    const byId = await repository.findById("revolutionary-army");
    assert.equal(byId.MemberCount, 2);
    assert.equal(byId.CurrentMemberCount, 1);
});
