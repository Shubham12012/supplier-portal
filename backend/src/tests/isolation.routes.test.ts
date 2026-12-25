import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { app } from '../app.js';
import { Comment } from '../models/Comment.js';
import { Part } from '../models/Part.js';
import { Quote } from '../models/Quote.js';
import { Rfq } from '../models/Rfq.js';
import { Supplier } from '../models/Supplier.js';
import { User } from '../models/User.js';

const PASSWORD = 'Password123!';

jest.setTimeout(60000);

describe('Route-level supplier isolation & upload validation', () => {
  let mongoServer: MongoMemoryServer | undefined;
  let uploadDir: string;

  let buyerToken: string;
  let supplierAToken: string;

  let supplierAId: Types.ObjectId;
  let supplierBId: Types.ObjectId;
  let rfqABId: Types.ObjectId;
  let rfqBOnlyId: Types.ObjectId;
  let quoteAId: Types.ObjectId;
  let quoteBId: Types.ObjectId;

  beforeAll(async () => {
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-isolation-'));
    process.env.UPLOAD_DIR = uploadDir;

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const passwordHash = await bcrypt.hash(PASSWORD, 4);

    const buyer = await User.create({
      name: 'Test Buyer',
      email: 'buyer@test.example',
      passwordHash,
      role: 'buyer',
    });

    await User.create({
      name: 'Test Manager',
      email: 'manager@test.example',
      passwordHash,
      role: 'manager',
    });

    const supplierA = await Supplier.create({
      name: 'Supplier Alpha',
      country: 'India',
      state: 'Active',
      code: 'SUP-IN-TEST01',
    });
    const supplierB = await Supplier.create({
      name: 'Supplier Beta',
      country: 'Germany',
      state: 'Active',
      code: 'SUP-DE-TEST02',
    });
    supplierAId = supplierA._id;
    supplierBId = supplierB._id;

    const userA = await User.create({
      name: 'Alpha User',
      email: 'supplier.a@test.example',
      passwordHash,
      role: 'supplier',
      supplierId: supplierAId,
    });
    const userB = await User.create({
      name: 'Beta User',
      email: 'supplier.b@test.example',
      passwordHash,
      role: 'supplier',
      supplierId: supplierBId,
    });

    const part = await Part.create({
      partNumber: 'TST-GBX-001',
      name: 'Test Gearbox',
      description: 'Test part for isolation suite',
      modelUrl: '/models/part.glb',
    });

    const futureDeadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

    const rfqAB = await Rfq.create({
      title: 'Shared RFQ',
      partId: part._id,
      currency: 'USD',
      deadline: futureDeadline,
      bidList: [supplierAId, supplierBId],
      status: 'sent',
      createdBy: buyer._id,
      sentAt: new Date(),
    });
    rfqABId = rfqAB._id;

    const rfqBOnly = await Rfq.create({
      title: 'Beta Only RFQ',
      partId: part._id,
      currency: 'USD',
      deadline: futureDeadline,
      bidList: [supplierBId],
      status: 'sent',
      createdBy: buyer._id,
      sentAt: new Date(),
    });
    rfqBOnlyId = rfqBOnly._id;

    const quoteA = await Quote.create({
      rfqId: rfqABId,
      supplierId: supplierAId,
      version: 1,
      filename: 'alpha_quote.xlsx',
      processingStatus: 'completed',
      submittedBy: userA._id,
      submittedAt: new Date(),
    });
    const storedA = `${quoteA._id.toString()}.xlsx`;
    fs.writeFileSync(path.join(uploadDir, storedA), Buffer.from('PK-alpha-test-content'));
    quoteA.storedFilename = storedA;
    await quoteA.save();
    quoteAId = quoteA._id;

    const quoteB = await Quote.create({
      rfqId: rfqABId,
      supplierId: supplierBId,
      version: 1,
      filename: 'beta_quote.xlsx',
      processingStatus: 'completed',
      submittedBy: userB._id,
      submittedAt: new Date(),
    });
    const storedB = `${quoteB._id.toString()}.xlsx`;
    fs.writeFileSync(path.join(uploadDir, storedB), Buffer.from('PK-beta-test-content'));
    quoteB.storedFilename = storedB;
    await quoteB.save();
    quoteBId = quoteB._id;

    await Comment.create({
      rfqId: rfqABId,
      supplierId: supplierAId,
      authorId: userA._id,
      authorRole: 'supplier',
      body: 'Alpha private thread comment',
      position: { x: 1, y: 2, z: 3 },
    });

    await Comment.create({
      rfqId: rfqABId,
      supplierId: supplierBId,
      authorId: userB._id,
      authorRole: 'supplier',
      body: 'Beta secret comment',
      position: { x: 4, y: 5, z: 6 },
    });

    const buyerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'buyer@test.example', password: PASSWORD })
      .expect(200);
    buyerToken = buyerLogin.body.token;

    const supplierALogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'supplier.a@test.example', password: PASSWORD })
      .expect(200);
    supplierAToken = supplierALogin.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
    if (uploadDir && fs.existsSync(uploadDir)) {
      fs.rmSync(uploadDir, { recursive: true, force: true });
    }
  });

  it('a) returns 403 when Supplier A requests Supplier B quote', async () => {
    await request(app)
      .get(`/api/quotes/${quoteBId.toString()}`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(403);
  });

  it('b) returns 403 when Supplier A downloads Supplier B quote file', async () => {
    await request(app)
      .get(`/api/quotes/${quoteBId.toString()}/file`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(403);
  });

  it('c) returns 403 when Supplier A requests an RFQ it is not invited to', async () => {
    await request(app)
      .get(`/api/rfqs/${rfqBOnlyId.toString()}`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(403);
  });

  it('d) returns only Supplier A quotes even when ?supplierId=B is supplied', async () => {
    const res = await request(app)
      .get(`/api/rfqs/${rfqABId.toString()}/quotes?supplierId=${supplierBId.toString()}`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(200);

    expect(Array.isArray(res.body.quotes)).toBe(true);
    expect(res.body.quotes).toHaveLength(1);
    expect(String(res.body.quotes[0]._id)).toBe(quoteAId.toString());
  });

  it('e) returns only Supplier A comments even when ?supplierId=B is supplied', async () => {
    const res = await request(app)
      .get(`/api/rfqs/${rfqABId.toString()}/comments?supplierId=${supplierBId.toString()}`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(200);

    expect(Array.isArray(res.body.comments)).toBe(true);
    expect(res.body.comments).toHaveLength(1);
    expect(res.body.comments[0].body).toBe('Alpha private thread comment');
  });

  it('f) excludes Supplier B from bidList in Supplier A RFQ response', async () => {
    const res = await request(app)
      .get(`/api/rfqs/${rfqABId.toString()}`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .expect(200);

    const bidListIds = res.body.rfq.bidList.map((entry: { _id: string } | string) =>
      typeof entry === 'object' ? String(entry._id) : String(entry),
    );
    expect(bidListIds).toEqual([supplierAId.toString()]);
    expect(bidListIds).not.toContain(supplierBId.toString());
  });

  it('g) allows Buyer to read both Supplier A and Supplier B quotes', async () => {
    const listRes = await request(app)
      .get(`/api/rfqs/${rfqABId.toString()}/quotes`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);

    const quoteIds = listRes.body.quotes.map((q: { _id: string }) => String(q._id));
    expect(quoteIds).toHaveLength(2);
    expect(quoteIds).toContain(quoteAId.toString());
    expect(quoteIds).toContain(quoteBId.toString());

    await request(app)
      .get(`/api/quotes/${quoteAId.toString()}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);

    await request(app)
      .get(`/api/quotes/${quoteBId.toString()}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
  });

  it('rejects a renamed non-zip .xlsx upload whose first 2 bytes are not PK', async () => {
    const res = await request(app)
      .post(`/api/rfqs/${rfqABId.toString()}/quotes`)
      .set('Authorization', `Bearer ${supplierAToken}`)
      .attach('file', Buffer.from('not a real xlsx file'), 'fake.xlsx')
      .expect(400);

    expect(res.body.error).toBe('File is not a valid .xlsx workbook');
  });
});
