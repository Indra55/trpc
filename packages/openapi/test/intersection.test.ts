import * as path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { generateOpenAPIDocument } from '../src/generate';
import { heyApiServerResource } from './heyApiServer';
import { memoize } from './memoize';
import { client } from './routers/edgeCaseRouter-heyapi/client.gen';
import { Sdk } from './routers/edgeCaseRouter-heyapi/sdk.gen';
import type {
  Intersection,
  IntersectionCyclicResponses,
  IntersectionNamedWithInlineResponses,
  IntersectionNamedWithNarrowedKeyResponses,
  IntersectionNamedWithRecordResponses,
  IntersectionNode,
  IntersectionUser,
  IntersectionUserResponses,
  IntersectionZodIntersectionData,
  IntersectionZodIntersectionResponses,
} from './routers/edgeCaseRouter-heyapi/types.gen';
import { EdgeCaseRouter } from './routers/edgeCaseRouter.router';
import {
  requireEnvelopeDataSchema,
  requireInputSchema,
  requireOutputData,
  requireSchema,
} from './types';
import { validateOpenApi } from './validateOpenApi';

const edgeCaseRouterPath = path.resolve(
  __dirname,
  'routers',
  'edgeCaseRouter.router.ts',
);

const getDoc = memoize(() =>
  generateOpenAPIDocument(edgeCaseRouterPath, {
    exportName: 'EdgeCaseRouter',
    title: 'Intersection API',
    version: '1.0.0',
  }),
);

describe('generateOpenAPIDocument object intersections', () => {
  it('produces a valid OpenAPI document', async () => {
    const doc = await getDoc();
    const problems = await validateOpenApi(JSON.stringify(doc, null, 2));
    expect(JSON.stringify(problems, null, 2)).toEqual('[]');
  });

  it('keeps standalone named schemas closed', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({ doc, procPath: 'intersection.user' }),
    ).toEqual({ $ref: '#/components/schemas/IntersectionUser' });
    expect(requireSchema(doc, 'IntersectionUser')).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, name: { type: 'string' } },
      required: ['id', 'name'],
      additionalProperties: false,
    });
  });

  it('merges a named object intersected with an inline object', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'intersection.namedWithInline',
      }),
    ).toEqual({
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string', enum: ['admin', 'member'] },
      },
      required: ['id', 'name', 'role'],
      additionalProperties: false,
    });
  });

  it('opens allOf branches and closes outer schema with unevaluatedProperties for narrowed keys', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'intersection.namedWithNarrowedKey',
      }),
    ).toEqual({
      allOf: [
        {
          type: 'object',
          properties: { id: { type: 'string' }, name: { type: 'string' } },
          required: ['id', 'name'],
        },
        {
          type: 'object',
          properties: { id: { type: 'string', const: 'admin' } },
          required: ['id'],
        },
      ],
      unevaluatedProperties: false,
    });
  });

  it('preserves additionalProperties when intersecting a named object with a Record', async () => {
    const doc = await getDoc();
    expect(
      requireEnvelopeDataSchema({
        doc,
        procPath: 'intersection.namedWithRecord',
      }),
    ).toEqual({
      type: 'object',
      properties: { id: { type: 'string' }, name: { type: 'string' } },
      required: ['id', 'name'],
      additionalProperties: { type: 'string' },
    });
  });

  it('handles a cyclic object intersected with extra properties', async () => {
    const doc = await getDoc();
    const node = requireSchema(doc, 'IntersectionNode');
    expect(node.additionalProperties).toBe(false);
    const childRef = node.properties?.['child']?.$ref;
    if (!childRef) {
      throw new Error('Expected IntersectionNode.child to be a $ref');
    }
    const childName = childRef.slice('#/components/schemas/'.length);
    expect(requireSchema(doc, childName)).toEqual({
      type: 'object',
      properties: {
        id: { type: 'string' },
        child: { $ref: childRef },
        tag: { type: 'string' },
      },
      required: ['id', 'tag'],
      additionalProperties: false,
    });
  });

  it('merges z.intersection input and output with shared keys', async () => {
    const doc = await getDoc();
    const expected = {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        role: { type: 'string', enum: ['admin', 'member'] },
      },
      required: ['id', 'name', 'role'],
      additionalProperties: false,
    };

    expect(
      requireInputSchema(doc, 'intersection.zodIntersection', 'post'),
    ).toEqual(expected);
    expect(
      requireOutputData({
        doc,
        procPath: 'intersection.zodIntersection',
        method: 'post',
      }),
    ).toEqual(expected);
  });
});

describe('hey-api client for object intersections', () => {
  it('generates accurate client types for intersected schemas', () => {
    expectTypeOf<
      IntersectionUserResponses[200]['result']['data']
    >().toEqualTypeOf<IntersectionUser>();
    expectTypeOf<
      IntersectionNamedWithInlineResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; name: string; role: 'admin' | 'member' }>();
    expectTypeOf<
      IntersectionNamedWithNarrowedKeyResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; name: string } & { id: 'admin' }>();
    expectTypeOf<
      IntersectionNamedWithRecordResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; name: string; [key: string]: string }>();
    expectTypeOf<
      IntersectionCyclicResponses[200]['result']['data']
    >().toEqualTypeOf<IntersectionNode>();
    expectTypeOf<Intersection>().toEqualTypeOf<{
      id: string;
      child?: Intersection;
      tag: string;
    }>();
    expectTypeOf<IntersectionZodIntersectionData['body']>().toEqualTypeOf<{
      id: string;
      name: string;
      role: 'admin' | 'member';
    }>();
    expectTypeOf<
      IntersectionZodIntersectionResponses[200]['result']['data']
    >().toEqualTypeOf<{ id: string; name: string; role: 'admin' | 'member' }>();
  });

  it('round-trips intersected payloads through the generated SDK', async () => {
    await using _server = await heyApiServerResource({
      router: EdgeCaseRouter,
      client,
    });
    const sdk = new Sdk({ client });

    expect((await sdk.intersection.user()).data?.result.data).toEqual({
      id: '1',
      name: 'Alice',
    });
    expect(
      (await sdk.intersection.namedWithInline()).data?.result.data,
    ).toEqual({ id: '1', name: 'Alice', role: 'admin' });
    expect(
      (await sdk.intersection.namedWithNarrowedKey()).data?.result.data,
    ).toEqual({ id: 'admin', name: 'Alice' });
    expect(
      (await sdk.intersection.namedWithRecord()).data?.result.data,
    ).toEqual({ id: '1', name: 'Alice', extraKey: 'val' });
    expect((await sdk.intersection.cyclic()).data?.result.data).toEqual({
      id: 'root',
      child: { id: 'leaf', tag: 'v1' },
    });
    expect(
      (
        await sdk.intersection.zodIntersection({
          body: { id: '1', name: 'Alice', role: 'admin' },
        })
      ).data?.result.data,
    ).toEqual({ id: '1', name: 'Alice', role: 'admin' });
  });
});
