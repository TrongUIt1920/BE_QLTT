# Dependency baseline

Ngày kiểm tra: 29/12/2026. Exact versions ở package.json; toàn bộ transitive tree và integrity ở package-lock.json.

Runtime yêu cầu Node 24.22.1 LTS (bản vá security 21/10/2026), npm 10+. SQL Server image target là `mcr.microsoft.com/mssql/server:2022-latest`. Node image target 24.22.1-bookworm-slim.

| Package               | Version pin | License      | Node engines   |
| --------------------- | ----------- | ------------ | -------------- |
| @fastify/cors         | 11.2.0      | MIT          | không khai báo |
| @fastify/swagger      | 9.7.0       | MIT          | không khai báo |
| @prisma/adapter-mssql | 7.8.0       | Apache-2.0   | không khai báo |
| @prisma/client        | 7.8.0       | Apache-2.0   | ^20.19         |     | ^22.12    |     | >=24.0   |
| @sinclair/typebox     | 0.34.35     | MIT          | không khai báo |
| fast-jwt              | 6.2.4       | Apache-2.0   | >=20           |
| fastify               | 5.8.5       | MIT          | không khai báo |
| mssql                 | 12.8.9      | MIT          | >=18.19.0      |
| ajv                   | 8.20.0      | MIT          | không khai báo |
| ajv-formats           | 3.0.1       | MIT          | không khai báo |
| @eslint/js            | 10.0.1      | MIT          | ^20.19.0       |     | ^22.13.0  |     | >=24     |
| @types/node           | 24.10.9     | MIT          | không khai báo |
| @types/mssql          | 12.3.2      | MIT          | không khai báo |
| dotenv                | 17.4.2      | BSD-2-Clause | >=12           |
| eslint                | 10.6.0      | MIT          | ^20.19.0       |     | ^22.13.0  |     | >=24     |
| prettier              | 3.9.5       | MIT          | >=14           |
| prisma                | 7.8.0       | Apache-2.0   | ^20.19         |     | ^22.12    |     | >=24.0   |
| tsx                   | 4.23.0      | MIT          | >=18.0.0       |
| typescript            | 5.9.3       | Apache-2.0   | >=14.17        |
| typescript-eslint     | 8.59.3      | MIT          | ^18.18.0       |     | ^20.9.0   |     | >=21.1.0 |
| vite                  | 7.3.1       | MIT          | ^20.19.0       |     | >=22.12.0 |
| vitest                | 4.0.18      | MIT          | ^20.0.0        |     | ^22.0.0   |     | >=24.0.0 |
| openapi-types         | 12.1.3      | MIT          | không khai báo |

Fastify plugin compatibility: @fastify/cors 11 và @fastify/swagger 9 hỗ trợ Fastify 5; app.ready và toàn bộ route tests đã chạy với bộ pin này. TypeBox provider dùng interface Fastify trực tiếp. Prisma CLI/client/adapter đồng bộ 7.8.0; generated TS build bằng NodeNext, importFileExtension=js. TypeScript 5.9.3 nằm trong peer range của typescript-eslint 8.59.3; ESLint 10 được peer hỗ trợ.

Không có dependency override. Vite được pin trực tiếp ở devDependencies vì Vitest sử dụng nó; không bundle frontend ứng dụng. Chọn stable artifact khả dụng trong npm cache thay vì tải prerelease hoặc tự nâng major theo latest. Fastify/tooling có thể có patch mới hơn; cần review và nâng đồng bộ khi registry khả dụng.

Trước release phải chạy CI online, xử lý high/critical hoặc ghi exception có owner, lý do, phạm vi và hạn xử lý; không tự thêm ignore.

Sources: [Node security](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), [Fastify CORS compatibility](https://github.com/fastify/fastify-cors#compatibility), [Fastify Swagger compatibility](https://github.com/fastify/fastify-swagger#compatibility), [Prisma 7 upgrade](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Prisma SQL Server](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sql-server), package engines/licenses từ artifacts đã cài.
