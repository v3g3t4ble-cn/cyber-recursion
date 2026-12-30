import type { DatabaseMigration } from "../migration.js"

const migration: DatabaseMigration.Migration = {
  id: "20261230115302_agent_memory",
  statements: [
    `
        CREATE TABLE \`agent_memory\` (
          \`namespace\` text NOT NULL,
          \`key\` text NOT NULL,
          \`owner_session_id\` text,
          \`kind\` text NOT NULL,
          \`content\` text NOT NULL,
          \`version\` text NOT NULL,
          \`agent\` text NOT NULL,
          \`session_id\` text NOT NULL,
          \`message_id\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`agent_memory_pk\` PRIMARY KEY(\`namespace\`, \`key\`),
          CONSTRAINT \`fk_agent_memory_owner_session_id_session_v2_id_fk\` FOREIGN KEY (\`owner_session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `,
    `CREATE INDEX \`agent_memory_recent_idx\` ON \`agent_memory\` (\`namespace\`,\`time_updated\`,\`key\`);`,
    `CREATE INDEX \`agent_memory_owner_idx\` ON \`agent_memory\` (\`owner_session_id\`);`,
  ],
}

export default migration
