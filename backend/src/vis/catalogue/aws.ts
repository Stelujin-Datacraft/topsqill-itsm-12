/**
 * Lets AWS be read like the other catalogue tools. Amazon's own SDK signs and sends each request,
 * and the answer is given back as `{ items, next }`, so paging, errors and sample data are shared.
 */
import type { ToolValues } from './tools';

type Row = Record<string, unknown>;
type Page = { items: Row[]; next?: string };
/** `size` is what the list asks for, and each service has its own limits. */
type Read = (config: AwsConfig, page: { size: number; next?: string }, abortSignal: AbortSignal | undefined) => Promise<Page>;

interface AwsConfig {
  region: string;
  credentials: { accessKeyId: string; secretAccessKey: string };
  maxAttempts: number;
}

const SIGN_IN_ERRORS = /^(AuthFailure|InvalidClientTokenId|UnrecognizedClientException|SignatureDoesNotMatch|InvalidSignatureException|InvalidAccessKeyId|IncompleteSignature|InvalidToken|InvalidTokenException|NotAuthorizedException|RequestExpired)$/;
const ACCESS_ERRORS = /^(AccessDenied|AccessDeniedException|UnauthorizedOperation|OptInRequired|SubscriptionRequiredException)$/;
const BUSY_ERRORS = /Throttl|TooManyRequests|RequestLimitExceeded|SlowDown/;

/** Mapping works on field names and single values, so dates become text and each tag becomes a field. */
function plain(record: object): Row {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value]));
}

function withTags(record: Row, tags: Array<{ Key?: string; Value?: string }> | undefined): Row {
  const named = (tags || []).filter((tag) => tag.Key);
  return {
    ...record,
    Name: record.Name ?? named.find((tag) => tag.Key === 'Name')?.Value ?? null,
    Tags: named.map((tag) => `${tag.Key}=${tag.Value ?? ''}`),
    Tag: Object.fromEntries(named.filter((tag) => tag.Key !== 'Name').map((tag) => [tag.Key, tag.Value ?? ''])),
  };
}

const READERS: Record<string, Read> = {
  '/servers': async (config, { size, next }, abortSignal) => {
    const { EC2Client, DescribeInstancesCommand } = await import('@aws-sdk/client-ec2');
    const answer = await new EC2Client(config).send(new DescribeInstancesCommand({ MaxResults: size, NextToken: next }), { abortSignal });
    const servers = (answer.Reservations || []).flatMap((group) => (group.Instances || []).map((server) => withTags({
      ...plain(server),
      SecurityGroups: (server.SecurityGroups || []).map((entry) => entry.GroupName),
      Owner: group.OwnerId,
    }, server.Tags)));
    return { items: servers, next: answer.NextToken };
  },
  '/databases': async (config, { size, next }, abortSignal) => {
    const { RDSClient, DescribeDBInstancesCommand } = await import('@aws-sdk/client-rds');
    const answer = await new RDSClient(config).send(new DescribeDBInstancesCommand({ MaxRecords: size, Marker: next }), { abortSignal });
    return { items: (answer.DBInstances || []).map((database) => withTags(plain(database), database.TagList)), next: answer.Marker };
  },
  '/buckets': async (config, { size, next }, abortSignal) => {
    const { S3Client, ListBucketsCommand } = await import('@aws-sdk/client-s3');
    const answer = await new S3Client(config).send(new ListBucketsCommand({ MaxBuckets: size, ContinuationToken: next }), { abortSignal });
    return { items: (answer.Buckets || []).map(plain), next: answer.ContinuationToken };
  },
  '/functions': async (config, { size, next }, abortSignal) => {
    const { LambdaClient, ListFunctionsCommand } = await import('@aws-sdk/client-lambda');
    const answer = await new LambdaClient(config).send(new ListFunctionsCommand({ MaxItems: size, Marker: next }), { abortSignal });
    // Environment variables often hold passwords, and nothing here needs them.
    return { items: (answer.Functions || []).map(({ Environment: _environment, ...item }) => plain(item)), next: answer.NextMarker };
  },
  '/users': async (config, { size, next }, abortSignal) => {
    const { IAMClient, ListUsersCommand } = await import('@aws-sdk/client-iam');
    const answer = await new IAMClient(config).send(new ListUsersCommand({ MaxItems: size, Marker: next }), { abortSignal });
    return { items: (answer.Users || []).map(plain), next: answer.IsTruncated ? answer.Marker : undefined };
  },
  '/resources': async (config, { size, next }, abortSignal) => {
    const { ResourceGroupsTaggingAPIClient, GetResourcesCommand } = await import('@aws-sdk/client-resource-groups-tagging-api');
    const answer = await new ResourceGroupsTaggingAPIClient(config).send(new GetResourcesCommand({ ResourcesPerPage: size, PaginationToken: next || undefined }), { abortSignal });
    return {
      items: (answer.ResourceTagMappingList || []).map(({ ResourceARN: arn, Tags }) => {
        const [, , service, region, account] = String(arn).split(':');
        return withTags({ ResourceARN: arn, Service: service, Region: region || null, Account: account || null }, Tags);
      }),
      next: answer.PaginationToken || undefined,
    };
  },
};

function failure(error: unknown): Response {
  const { name = '', message = '', $metadata } = error as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
  const said = $metadata?.httpStatusCode;
  const status = SIGN_IN_ERRORS.test(name) ? 401
    : ACCESS_ERRORS.test(name) ? 403
      : BUSY_ERRORS.test(name) ? 429
        : said && said >= 500 ? 503 : said && said >= 400 ? said : 0;
  // Without a status the request never got an answer.
  if (!status) throw error;
  return Response.json({ message }, { status });
}

/** Takes the place of `fetch` for AWS. */
export function awsFetch(values: ToolValues): typeof fetch {
  const config: AwsConfig = {
    region: values.region,
    credentials: { accessKeyId: values.accessKeyId, secretAccessKey: values.secretAccessKey },
    // The tool client already decides when to try again.
    maxAttempts: 1,
  };
  return async (input, init) => {
    const url = new URL(String(input));
    const signal = init?.signal || undefined;
    try {
      let next = url.searchParams.get('next') || undefined;
      for (;;) {
        const page = await READERS[url.pathname](config, { size: Number(url.searchParams.get('size')), next }, signal);
        // AWS can give an empty page before the last one.
        if (page.items.length || !page.next || page.next === next) return Response.json(page);
        next = page.next;
      }
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      return failure(error);
    }
  };
}
