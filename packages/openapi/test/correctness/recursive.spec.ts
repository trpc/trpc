import * as z from 'zod';
import { generateOpenApiDoc } from '../harness/generateOpenApiDoc';
import { baseProcedure, t } from '../harness/trpc';

/** A tree node with children of the same type */
interface TreeNode {
  value: string;
  children: TreeNode[];
}

/** A linked list with nullable self-reference */
interface LinkedListNode {
  value: number;
  next: LinkedListNode | null;
}

/** A graph node with multiple neighbors (cyclic graph structure) */
interface GraphNode {
  id: string;
  label: string;
  neighbors: GraphNode[];
}

/** Mutual recursion: Person references Pet, Pet references Person */
interface Person {
  name: string;
  pets: Pet[];
}

interface Pet {
  name: string;
  owner: Person;
}

/** JSON-like recursive type (union of primitives, arrays, and objects) */
type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** Recursive type with optional self-reference */
interface Comment {
  text: string;
  replies?: Comment[];
}

/** Recursive type nested inside another structure */
interface Department {
  name: string;
  manager: string;
  subdepartments: Department[];
}

interface Organization {
  name: string;
  rootDepartment: Department;
}

/** Deeply nested recursive - a filesystem-like structure */
interface FileSystemEntry {
  name: string;
  entries: FileSystemEntry[];
  parent: FileSystemEntry | null;
}

/** Recursive type through a Record/Map */
interface CategoryMap {
  name: string;
  children: Record<string, CategoryMap>;
}

/** Triple mutual recursion: A -> B -> C -> A */
interface NodeA {
  value: string;
  toB: NodeB;
}

interface NodeB {
  value: number;
  toC: NodeC;
}

interface NodeC {
  value: boolean;
  toA: NodeA | null;
}

type Category = {
  name: string;
  subcategories: Category[];
};

type ZodCategory = {
  name: string;
  createdAt: Date;
  subcategories: ZodCategory[];
};

type ZodTreeNode = {
  value: string;
  createdAt: Date;
  children: ZodTreeNode[];
};

type ZodLinkedList = {
  value: number;
  createdAt: Date;
  next: ZodLinkedList | null;
};

type ZodComment = {
  text: string;
  createdAt: Date;
  replies?: ZodComment[];
};

const categorySchema: z.ZodType<Category> = z.lazy(() =>
  z.object({
    name: z.string(),
    subcategories: z.array(categorySchema),
  }),
);

const zodCategorySchema: z.ZodType<ZodCategory> = z.lazy(() =>
  z.object({
    name: z.string(),
    createdAt: z.date(),
    subcategories: z.array(zodCategorySchema),
  }),
);

const zodTreeNodeSchema: z.ZodType<ZodTreeNode> = z.lazy(() =>
  z.object({
    value: z.string(),
    createdAt: z.date(),
    children: z.array(zodTreeNodeSchema),
  }),
);

const zodLinkedListSchema: z.ZodType<ZodLinkedList> = z.lazy(() =>
  z.object({
    value: z.number(),
    createdAt: z.date(),
    next: zodLinkedListSchema.nullable(),
  }),
);

const zodCommentSchema: z.ZodType<ZodComment> = z.lazy(() =>
  z.object({
    text: z.string(),
    createdAt: z.date(),
    replies: z.array(zodCommentSchema).optional(),
  }),
);

type Fields = { id: string };
type Recursive = Promise<Recursive> & Fields;
type RecursiveOut = { value: Recursive | string };

describe('recursive types', () => {
  it('documents a self-referencing array property with a component $ref', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Tree: children is array of self */
        procedure: baseProcedure.query((): TreeNode => ({
          value: 'root',
          children: [{ value: 'child', children: [] }],
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Tree: children is array of self",
          "output": { "$ref": "#/components/schemas/TreeNode" },
        },
        "#/components/schemas": {
          "TreeNode": {
            "type": "object",
            "properties": {
              "value": { "type": "string" },
              "children": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/TreeNode" },
              },
            },
            "required": ["value", "children"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: TreeNode;
      };
    }>();
  });

  it('documents a nullable self reference with oneOf null', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Linked list: nullable self-reference */
        procedure: baseProcedure.query((): LinkedListNode => ({
          value: 1,
          next: { value: 2, next: null },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Linked list: nullable self-reference",
          "output": { "$ref": "#/components/schemas/LinkedListNode" },
        },
        "#/components/schemas": {
          "LinkedListNode": {
            "type": "object",
            "properties": {
              "value": { "type": "number" },
              "next": {
                "oneOf": [
                  { "$ref": "#/components/schemas/LinkedListNode" },
                  { "type": "null" },
                ],
              },
            },
            "required": ["value", "next"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: LinkedListNode;
      };
    }>();
  });

  it('documents a recursive z.lazy input and its inferred output with one component', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        procedure: baseProcedure
          .input(categorySchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "input": { "$ref": "#/components/schemas/Category" },
          "output": { "$ref": "#/components/schemas/Category" },
        },
        "#/components/schemas": {
          "Category": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "subcategories": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/Category" },
              },
            },
            "required": ["name", "subcategories"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: Category;
        output: Category;
      };
    }>();
  });

  it('documents a graph node whose neighbours are itself', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Graph: array of self (cyclic) */
        procedure: baseProcedure.query((): GraphNode => {
          const node: GraphNode = { id: '1', label: 'A', neighbors: [] };
          return node;
        }),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Graph: array of self (cyclic)",
          "output": { "$ref": "#/components/schemas/GraphNode" },
        },
        "#/components/schemas": {
          "GraphNode": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "label": { "type": "string" },
              "neighbors": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/GraphNode" },
              },
            },
            "required": ["id", "label", "neighbors"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: GraphNode;
      };
    }>();
  });

  it('documents mutually recursive types as two components', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Mutual recursion: Person <-> Pet */
        procedure: baseProcedure.query((): Person => ({
          name: 'Alice',
          pets: [{ name: 'Rex', owner: { name: 'Alice', pets: [] } }],
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Mutual recursion: Person <-> Pet",
          "output": { "$ref": "#/components/schemas/Person" },
        },
        "#/components/schemas": {
          "Person": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "pets": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/Pet" },
              },
            },
            "required": ["name", "pets"],
            "additionalProperties": false,
          },
          "Pet": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "owner": { "$ref": "#/components/schemas/Person" },
            },
            "required": ["name", "owner"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Person;
      };
    }>();
  });

  it('documents a recursive JSON value union', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** JSON-like recursive union type */
        procedure: baseProcedure.query((): { data: JsonValue } => ({
          data: { key: [1, 'two', true, null, { nested: 'value' }] },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "JSON-like recursive union type",
          "output": {
            "type": "object",
            "properties": { "data": { "$ref": "#/components/schemas/JsonValue" } },
            "required": ["data"],
            "additionalProperties": false,
          },
        },
        "#/components/schemas": {
          "JsonValue": {
            "oneOf": [
              { "type": "string" },
              { "type": "number" },
              {
                "type": "array",
                "items": { "$ref": "#/components/schemas/JsonValue" },
              },
              {
                "type": "object",
                "additionalProperties": { "$ref": "#/components/schemas/JsonValue" },
              },
              { "type": "boolean" },
              { "type": "null" },
            ],
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: { data: JsonValue };
      };
    }>();
  });

  it('leaves an optional self reference out of required', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Optional self-reference */
        procedure: baseProcedure.query((): Comment => ({
          text: 'Hello',
          replies: [{ text: 'Reply' }],
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Optional self-reference",
          "output": { "$ref": "#/components/schemas/Comment" },
        },
        "#/components/schemas": {
          "Comment": {
            "type": "object",
            "properties": {
              "text": { "type": "string" },
              "replies": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/Comment" },
              },
            },
            "required": ["text"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Comment;
      };
    }>();
  });

  it('documents a recursive type nested in a non-recursive wrapper', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Recursive type nested inside a non-recursive wrapper */
        procedure: baseProcedure.query((): Organization => ({
          name: 'Acme',
          rootDepartment: {
            name: 'Engineering',
            manager: 'Alice',
            subdepartments: [],
          },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Recursive type nested inside a non-recursive wrapper",
          "output": { "$ref": "#/components/schemas/Organization" },
        },
        "#/components/schemas": {
          "Organization": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "rootDepartment": { "$ref": "#/components/schemas/Department" },
            },
            "required": ["name", "rootDepartment"],
            "additionalProperties": false,
          },
          "Department": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "manager": { "type": "string" },
              "subdepartments": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/Department" },
              },
            },
            "required": ["name", "manager", "subdepartments"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: Organization;
      };
    }>();
  });

  it('documents array and nullable self references on one type', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** FileSystem with both array and nullable self-reference */
        procedure: baseProcedure.query((): FileSystemEntry => ({
          name: 'root',
          entries: [{ name: 'file.txt', entries: [], parent: null }],
          parent: null,
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "FileSystem with both array and nullable self-reference",
          "output": { "$ref": "#/components/schemas/FileSystemEntry" },
        },
        "#/components/schemas": {
          "FileSystemEntry": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "entries": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/FileSystemEntry" },
              },
              "parent": {
                "oneOf": [
                  { "$ref": "#/components/schemas/FileSystemEntry" },
                  { "type": "null" },
                ],
              },
            },
            "required": ["name", "entries", "parent"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: FileSystemEntry;
      };
    }>();
  });

  it('documents recursion through a Record value', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Recursive type through Record */
        procedure: baseProcedure.query((): CategoryMap => ({
          name: 'root',
          children: {
            child1: { name: 'child1', children: {} },
          },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Recursive type through Record",
          "output": { "$ref": "#/components/schemas/CategoryMap" },
        },
        "#/components/schemas": {
          "CategoryMap": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "children": {
                "type": "object",
                "additionalProperties": { "$ref": "#/components/schemas/CategoryMap" },
              },
            },
            "required": ["name", "children"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: CategoryMap;
      };
    }>();
  });

  it('documents a three-type recursion cycle', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Triple mutual recursion: A -> B -> C -> A */
        procedure: baseProcedure.query((): NodeA => ({
          value: 'a',
          toB: {
            value: 1,
            toC: {
              value: true,
              toA: null,
            },
          },
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Triple mutual recursion: A -> B -> C -> A",
          "output": { "$ref": "#/components/schemas/NodeA" },
        },
        "#/components/schemas": {
          "NodeA": {
            "type": "object",
            "properties": {
              "value": { "type": "string" },
              "toB": { "$ref": "#/components/schemas/NodeB" },
            },
            "required": ["value", "toB"],
            "additionalProperties": false,
          },
          "NodeB": {
            "type": "object",
            "properties": {
              "value": { "type": "number" },
              "toC": { "$ref": "#/components/schemas/NodeC" },
            },
            "required": ["value", "toC"],
            "additionalProperties": false,
          },
          "NodeC": {
            "type": "object",
            "properties": {
              "value": { "type": "boolean" },
              "toA": {
                "oneOf": [{ "$ref": "#/components/schemas/NodeA" }, { "type": "null" }],
              },
            },
            "required": ["value", "toA"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: void;
        output: NodeA;
      };
    }>();
  });

  it('documents a recursive z.lazy category with a Date property', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Zod recursive category tree */
        procedure: baseProcedure
          .input(zodCategorySchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Zod recursive category tree",
          "input": { "$ref": "#/components/schemas/ZodCategory" },
          "output": { "$ref": "#/components/schemas/ZodCategory" },
        },
        "#/components/schemas": {
          "ZodCategory": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "createdAt": { "type": "string", "format": "date-time" },
              "subcategories": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/ZodCategory" },
              },
            },
            "required": ["name", "createdAt", "subcategories"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ZodCategory;
        output: ZodCategory;
      };
    }>();
  });

  it('documents a recursive z.lazy tree node', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Zod recursive tree node */
        procedure: baseProcedure
          .input(zodTreeNodeSchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Zod recursive tree node",
          "input": { "$ref": "#/components/schemas/ZodTreeNode" },
          "output": { "$ref": "#/components/schemas/ZodTreeNode" },
        },
        "#/components/schemas": {
          "ZodTreeNode": {
            "type": "object",
            "properties": {
              "value": { "type": "string" },
              "createdAt": { "type": "string", "format": "date-time" },
              "children": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/ZodTreeNode" },
              },
            },
            "required": ["value", "createdAt", "children"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ZodTreeNode;
        output: ZodTreeNode;
      };
    }>();
  });

  it('documents a recursive z.lazy linked list with a nullable self reference', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Zod recursive linked list with nullable */
        procedure: baseProcedure
          .input(zodLinkedListSchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Zod recursive linked list with nullable",
          "input": { "$ref": "#/components/schemas/ZodLinkedList" },
          "output": { "$ref": "#/components/schemas/ZodLinkedList" },
        },
        "#/components/schemas": {
          "ZodLinkedList": {
            "type": "object",
            "properties": {
              "value": { "type": "number" },
              "createdAt": { "type": "string", "format": "date-time" },
              "next": {
                "oneOf": [
                  { "$ref": "#/components/schemas/ZodLinkedList" },
                  { "type": "null" },
                ],
              },
            },
            "required": ["value", "createdAt", "next"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ZodLinkedList;
        output: ZodLinkedList;
      };
    }>();
  });

  it('documents a recursive z.lazy comment with an optional self reference', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        /** Zod recursive comment with optional */
        procedure: baseProcedure
          .input(zodCommentSchema)
          .query(({ input }) => input),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /procedure": {
          "description": "Zod recursive comment with optional",
          "input": { "$ref": "#/components/schemas/ZodComment" },
          "output": { "$ref": "#/components/schemas/ZodComment" },
        },
        "#/components/schemas": {
          "ZodComment": {
            "type": "object",
            "properties": {
              "text": { "type": "string" },
              "createdAt": { "type": "string", "format": "date-time" },
              "replies": {
                "type": "array",
                "items": { "$ref": "#/components/schemas/ZodComment" },
              },
            },
            "required": ["text", "createdAt"],
            "additionalProperties": false,
          },
        },
      }
    `);
    await expect(doc).toGenerateHeyApiTypes<{
      procedure: {
        input: ZodComment;
        output: ZodComment;
      };
    }>();
  });

  it('emits no empty component schemas and no dangling $refs for recursive types', async () => {
    const router = t.router({
      tree: baseProcedure.query((): TreeNode => ({
        value: 'root',
        children: [],
      })),
      mutual: baseProcedure.query((): Person => ({ name: 'Alice', pets: [] })),
      json: baseProcedure.query((): { data: JsonValue } => ({ data: null })),
      categoryMap: baseProcedure.query((): CategoryMap => ({
        name: 'root',
        children: {},
      })),
      zodCategory: baseProcedure
        .input(zodCategorySchema)
        .query(({ input }) => input),
    });

    const doc = await generateOpenApiDoc(router);
    await expect(doc).toBeValidOpenApiDoc();
    await expect(doc).toGenerateHeyApiTypes<{
      tree: { input: void; output: TreeNode };
      mutual: { input: void; output: Person };
      json: { input: void; output: { data: JsonValue } };
      categoryMap: { input: void; output: CategoryMap };
      zodCategory: { input: ZodCategory; output: ZodCategory };
    }>();

    const schemas = doc.components?.schemas ?? {};
    expect(Object.keys(schemas).sort()).toEqual([
      'CategoryMap',
      'DefaultErrorData',
      'DefaultErrorShape',
      'JsonValue',
      'Person',
      'Pet',
      'TreeNode',
      'ZodCategory',
    ]);
    for (const [name, schema] of Object.entries(schemas)) {
      expect(Object.keys(schema), `${name} is not empty`).not.toHaveLength(0);
    }
    const refs = new Set(
      JSON.stringify(doc).match(/#\/components\/schemas\/[^"]+/g),
    );
    for (const ref of refs) {
      expect(
        schemas[ref.replace('#/components/schemas/', '')],
        `${ref} exists`,
      ).toBeDefined();
    }
  });

  it('normalizes a self-referential allOf without recursing forever', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        recursiveOutput: baseProcedure.query((): RecursiveOut => ({
          value: 'ok',
        })),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /recursiveOutput": { "output": { "$ref": "#/components/schemas/RecursiveOut" } },
        "#/components/schemas": {
          "RecursiveOut": {
            "type": "object",
            "properties": {
              "value": {
                "oneOf": [
                  { "type": "string" },
                  { "$ref": "#/components/schemas/Recursive" },
                ],
              },
            },
            "required": ["value"],
            "additionalProperties": false,
          },
          "Recursive": {
            "allOf": [
              { "$ref": "#/components/schemas/Recursive" },
              { "$ref": "#/components/schemas/Fields" },
            ],
          },
          "Fields": {
            "type": "object",
            "properties": { "id": { "type": "string" } },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
  });

  it.fails('generates hey-api types for a self-referential allOf (known failure: hey-api overflows the stack)', async () => {
    const doc = await generateOpenApiDoc(
      t.router({
        recursiveOutput: baseProcedure.query((): RecursiveOut => ({
          value: 'ok',
        })),
      }),
    );
    await expect(doc).toGenerateHeyApiTypes<{
      recursiveOutput: {
        input: void;
        output: { value: string | { id: string } };
      };
    }>();
  });

  it('keeps a recursive input strict when the output relaxed the cycle', async () => {
    type MutualInner = { back?: MutualOuter };
    type MutualOuter = { inner: MutualInner; outerAny: any };
    const doc = await generateOpenApiDoc(
      t.router({
        mutualOutput: baseProcedure.query((): MutualOuter => ({
          inner: {},
          outerAny: undefined,
        })),
        mutualInput: baseProcedure
          .input(z.custom<MutualInner>())
          .mutation(({ input }) => input.back?.outerAny),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /mutualOutput": { "output": { "$ref": "#/components/schemas/MutualOuter" } },
        "POST /mutualInput": { "input": { "$ref": "#/components/schemas/MutualInnerInput" } },
        "#/components/schemas": {
          "MutualOuter": {
            "type": "object",
            "properties": {
              "inner": { "$ref": "#/components/schemas/MutualInner" },
              "outerAny": {},
            },
            "required": ["inner"],
            "additionalProperties": false,
          },
          "MutualInner": {
            "type": "object",
            "properties": { "back": { "$ref": "#/components/schemas/MutualOuter" } },
            "additionalProperties": false,
          },
          "MutualInnerInput": {
            "type": "object",
            "properties": { "back": { "$ref": "#/components/schemas/MutualOuterInput" } },
            "additionalProperties": false,
          },
          "MutualOuterInput": {
            "type": "object",
            "properties": {
              "inner": { "$ref": "#/components/schemas/MutualInnerInput" },
              "outerAny": {},
            },
            "required": ["inner", "outerAny"],
            "additionalProperties": false,
          },
        },
      }
    `);
    type InnerOutput = { back?: OuterOutput };
    type OuterOutput = { inner: InnerOutput; outerAny?: unknown };
    type InnerInput = { back?: OuterInput };
    type OuterInput = { inner: InnerInput; outerAny: unknown };
    await expect(doc).toGenerateHeyApiTypes<{
      mutualOutput: { input: void; output: OuterOutput };
      mutualInput: { input: InnerInput; output: void };
    }>();
  });

  it('keeps a union alias that reaches a relaxed type strict for inputs', async () => {
    type AliasOuter = { maybe?: MaybeAliasInner; outerAny: any };
    type MaybeAliasInner = AliasInner | undefined;
    type AliasInner = { back: AliasOuter; again?: MaybeAliasInner };
    const doc = await generateOpenApiDoc(
      t.router({
        aliasOutput: baseProcedure.query((): AliasOuter => ({}) as AliasOuter),
        aliasInput: baseProcedure
          .input(z.custom<MaybeAliasInner>())
          .mutation(({ input }) => input?.back.outerAny),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /aliasOutput": { "output": { "$ref": "#/components/schemas/AliasOuter" } },
        "POST /aliasInput": { "input?": { "$ref": "#/components/schemas/MaybeAliasInnerInput" } },
        "#/components/schemas": {
          "AliasOuter": {
            "type": "object",
            "properties": {
              "maybe": { "$ref": "#/components/schemas/MaybeAliasInner" },
              "outerAny": {},
            },
            "additionalProperties": false,
          },
          "AliasInner": {
            "type": "object",
            "properties": {
              "back": { "$ref": "#/components/schemas/AliasOuter" },
              "again": { "$ref": "#/components/schemas/MaybeAliasInner" },
            },
            "required": ["back"],
            "additionalProperties": false,
          },
          "MaybeAliasInner": { "$ref": "#/components/schemas/AliasInner" },
          "AliasInnerInput": {
            "type": "object",
            "properties": {
              "back": { "$ref": "#/components/schemas/AliasOuterInput" },
              "again": { "$ref": "#/components/schemas/MaybeAliasInnerInput" },
            },
            "required": ["back"],
            "additionalProperties": false,
          },
          "AliasOuterInput": {
            "type": "object",
            "properties": {
              "maybe": { "$ref": "#/components/schemas/MaybeAliasInnerInput" },
              "outerAny": {},
            },
            "required": ["outerAny"],
            "additionalProperties": false,
          },
          "MaybeAliasInnerInput": { "$ref": "#/components/schemas/AliasInnerInput" },
        },
      }
    `);
    type OuterOutput = { maybe?: InnerOutput; outerAny?: unknown };
    type InnerOutput = { back: OuterOutput; again?: InnerOutput };
    type OuterInput = { maybe?: InnerInput; outerAny: unknown };
    type InnerInput = { back: OuterInput; again?: InnerInput };
    await expect(doc).toGenerateHeyApiTypes<{
      aliasOutput: { input: void; output: OuterOutput };
      aliasInput: { input: InnerInput | undefined; output: void };
    }>();
  });

  it('rechecks union overlap after recursive components complete', async () => {
    type RecursiveChoiceA = {
      id: string;
      choice: RecursiveChoice;
      payload: any;
    };
    type RecursiveChoiceB = { id: 'ok'; choice?: RecursiveChoice };
    type RecursiveChoice = RecursiveChoiceA | RecursiveChoiceB;
    const doc = await generateOpenApiDoc(
      t.router({
        recursiveChoiceOutput: baseProcedure.query((): RecursiveChoice => ({
          id: 'root',
          choice: { id: 'ok', choice: { id: 'ok' } },
          payload: undefined,
        })),
        recursiveChoiceInput: baseProcedure
          .input(z.custom<RecursiveChoice>())
          .mutation(({ input }) => input.id),
      }),
    );
    await expect(doc).toBeValidOpenApiDoc();
    expect(doc).toMatchInlineSnapshot(`
      {
        "GET /recursiveChoiceOutput": {
          "output": {
            "anyOf": [
              { "$ref": "#/components/schemas/RecursiveChoiceA" },
              { "$ref": "#/components/schemas/RecursiveChoiceB" },
            ],
          },
        },
        "POST /recursiveChoiceInput": {
          "input": { "$ref": "#/components/schemas/RecursiveChoiceInput" },
          "output": { "type": "string" },
        },
        "#/components/schemas": {
          "RecursiveChoiceA": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "choice": {
                "anyOf": [
                  { "$ref": "#/components/schemas/RecursiveChoiceA" },
                  { "$ref": "#/components/schemas/RecursiveChoiceB" },
                ],
              },
              "payload": {},
            },
            "required": ["id", "choice"],
            "additionalProperties": false,
          },
          "RecursiveChoiceB": {
            "type": "object",
            "properties": {
              "id": { "type": "string", "const": "ok" },
              "choice": {
                "anyOf": [
                  { "$ref": "#/components/schemas/RecursiveChoiceA" },
                  { "$ref": "#/components/schemas/RecursiveChoiceB" },
                ],
              },
            },
            "required": ["id"],
            "additionalProperties": false,
          },
          "RecursiveChoiceAInput": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "choice": { "$ref": "#/components/schemas/RecursiveChoiceInput" },
              "payload": {},
            },
            "required": ["id", "choice", "payload"],
            "additionalProperties": false,
          },
          "RecursiveChoiceInput": {
            "oneOf": [
              { "$ref": "#/components/schemas/RecursiveChoiceAInput" },
              { "$ref": "#/components/schemas/RecursiveChoiceBInput" },
            ],
          },
          "RecursiveChoiceBInput": {
            "type": "object",
            "properties": {
              "id": { "type": "string", "const": "ok" },
              "choice": {
                "oneOf": [
                  { "$ref": "#/components/schemas/RecursiveChoiceAInput" },
                  { "$ref": "#/components/schemas/RecursiveChoiceBInput" },
                ],
              },
            },
            "required": ["id"],
            "additionalProperties": false,
          },
        },
      }
    `);
    type ChoiceAOutput = {
      id: string;
      choice: ChoiceOutput;
      payload?: unknown;
    };
    type ChoiceBOutput = { id: 'ok'; choice?: ChoiceOutput };
    type ChoiceOutput = ChoiceAOutput | ChoiceBOutput;
    type ChoiceAInput = { id: string; choice: ChoiceInput; payload: unknown };
    type ChoiceBInput = { id: 'ok'; choice?: ChoiceInput };
    type ChoiceInput = ChoiceAInput | ChoiceBInput;
    await expect(doc).toGenerateHeyApiTypes<{
      recursiveChoiceOutput: { input: void; output: ChoiceOutput };
      recursiveChoiceInput: { input: ChoiceInput; output: string };
    }>();
  });
});
