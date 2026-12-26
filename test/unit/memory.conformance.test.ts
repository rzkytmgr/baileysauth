import { memory } from "../../src/adapters/memory";
import { runAdapterConformance } from "../../src/testing";

runAdapterConformance("memory", () => memory());
