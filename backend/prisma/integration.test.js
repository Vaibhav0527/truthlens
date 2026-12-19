import test from "node:test";
import assert from "node:assert/strict";
import pg from "./client.js";
import { randomUUID } from "node:crypto";

test("ownership, bookmark uniqueness and deletion inside a rolled-back transaction", async () => {
  const rollback = new Error("test rollback");
  try {
    await assert.rejects(pg.$transaction(async tx => {
      const user = await tx.user.create({data:{fullname:"Test",email:randomUUID()+"@example.com"}});
      const url = "https://example.com/" + randomUUID();
      await tx.article.create({data:{url,title:"Test",topic:"India",publisher:"Fixture",summary:"",published:new Date()}});
      const data = {userId:user.id,url};
      await tx.bookmark.createMany({data:[data,data],skipDuplicates:true});
      assert.equal(await tx.bookmark.count({where:data}),1);
      await tx.history.create({data:{userId:user.id,input_type:"text",verdict:"Unverified"}});
      await tx.user.delete({where:{id:user.id}});
      assert.equal(await tx.history.count({where:{userId:user.id}}),0);
      assert.equal(await tx.bookmark.count({where:data}),0);
      throw rollback;
    }, { maxWait: 10000, timeout: 25000 }), err => err === rollback);
  } finally { await pg.$disconnect(); }
});
