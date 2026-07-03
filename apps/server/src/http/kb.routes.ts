/** 全局知识库（静态展示）路由。需登录；一次性返回全量索引 + 正文（体量小）。 */
import { Hono } from 'hono';
import { requireAuth } from '../auth';
import { getKb } from '../kb';

const app = new Hono();
app.use('*', requireAuth);

app.get('/', (c) => c.json(getKb()));

export default app;
