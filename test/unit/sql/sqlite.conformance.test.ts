import { createSqlAdapter } from "../../../src/sql";
import { runAdapterConformance } from "../../../src/testing";
import {
    openSqlite,
    sqliteDialect,
    sqliteExecutor,
} from "../../support/sqlite";

runAdapterConformance("sql (node:sqlite)", () => createSqlAdapter(sqliteDialect, sqliteExecutor(openSqlite())));
