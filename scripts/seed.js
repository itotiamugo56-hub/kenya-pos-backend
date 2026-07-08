// FILE: scripts/seed.js
require('dotenv').config();
const { Pool } = require('pg');
const bcrypt = require('bcrypt');

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const branchResult = await client.query(
      `INSERT INTO branches (name, location, kra_pin)
       VALUES ('Demo Branch - Nairobi CBD', 'Nairobi, Kenya', 'P000000000A')
       RETURNING id`
    );
    const branchId = branchResult.rows[0].id;

    const ownerPinHash = await bcrypt.hash('1234', 10);
    const managerPinHash = await bcrypt.hash('2345', 10);
    const cashierPinHash = await bcrypt.hash('3456', 10);
    const lockedPinHash = await bcrypt.hash('9999', 10);

    const ownerResult = await client.query(
      `INSERT INTO users (branch_id, name, role, pin_hash)
       VALUES ($1, 'Demo Owner', 'owner', $2) RETURNING id`,
      [branchId, ownerPinHash]
    );
    const managerResult = await client.query(
      `INSERT INTO users (branch_id, name, role, pin_hash)
       VALUES ($1, 'Demo Manager', 'manager', $2) RETURNING id`,
      [branchId, managerPinHash]
    );
    const cashierResult = await client.query(
      `INSERT INTO users (branch_id, name, role, pin_hash)
       VALUES ($1, 'Demo Cashier', 'cashier', $2) RETURNING id`,
      [branchId, cashierPinHash]
    );
    // A deactivated user, to exercise the 403 deactivated-account path.
    const deactivatedResult = await client.query(
      `INSERT INTO users (branch_id, name, role, pin_hash, active)
       VALUES ($1, 'Deactivated Cashier', 'cashier', $2, false) RETURNING id`,
      [branchId, lockedPinHash]
    );

    await client.query('COMMIT');

    console.log('Seed complete.');
    console.log('branch_id      :', branchId);
    console.log('owner user_id  :', ownerResult.rows[0].id, '(PIN 1234)');
    console.log('manager user_id:', managerResult.rows[0].id, '(PIN 2345)');
    console.log('cashier user_id:', cashierResult.rows[0].id, '(PIN 3456)');
    console.log('deactivated id :', deactivatedResult.rows[0].id, '(PIN 9999, active=false)');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
