const { Sequelize } = require('sequelize');

const sequelize = new Sequelize(
  process.env.DB_NAME || 'wollo_water',
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || '',
  {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    dialect: 'mysql',
    benchmark: true,
    logging: process.env.NODE_ENV === 'production'
      ? (_sql, elapsedMs) => {
        if (elapsedMs >= Number(process.env.DB_SLOW_QUERY_MS || 1000)) {
          console.warn(JSON.stringify({ event: 'slow_database_query', durationMs: Math.round(elapsedMs) }));
        }
      }
      : false,
    define: { underscored: true, timestamps: true },
    pool: { max: 10, min: 0, acquire: 30000, idle: 10000 }
  }
);

module.exports = sequelize;
