// worker.js - 完整的鉴权系统 (前后端一体)
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    
    try {
      // 首次访问时自动初始化数据库
      await ensureDatabaseInitialized(env.DB);
      
      // API路由处理
      if (path.startsWith('/api/')) {
        return handleAPIRequest(request, env, path);
      }
      
      // 前端页面服务
      return serveFrontend(request, env, path);
      
    } catch (error) {
      return new Response(JSON.stringify({ 
        success: false, 
        error: '服务器错误: ' + error.message 
      }), { 
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }
}

// 数据库初始化函数
async function ensureDatabaseInitialized(db) {
  try {
    // 检查表是否存在
    const tableCheck = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='system_config'"
    ).first();
    
    if (!tableCheck) {
      console.log('初始化数据库表结构...');
      await initializeDatabaseTables(db);
    }
  } catch (error) {
    console.error('数据库初始化失败:', error);
    throw error;
  }
}

// 初始化数据库表结构
async function initializeDatabaseTables(db) {
  const initializationSQL = [
    `CREATE TABLE system_config (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_name TEXT NOT NULL DEFAULT '授权验证系统',
      page_title TEXT NOT NULL DEFAULT '授权码验证平台',
      updated_at INTEGER DEFAULT (strftime('%s', 'now'))
    )`,
    
    `CREATE TABLE auth_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'standard',
      start_date INTEGER NOT NULL,
      expiry_date INTEGER NOT NULL,
      channel TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at INTEGER DEFAULT (strftime('%s', 'now'))
    )`,
    
    `CREATE INDEX idx_auth_codes_code ON auth_codes(code)`,
    `CREATE INDEX idx_auth_codes_active ON auth_codes(is_active)`,
    
    `INSERT INTO system_config (id, page_name, page_title) 
     VALUES (1, '授权验证系统', '授权码验证平台')`,
     
    `INSERT INTO auth_codes (code, auth_type, start_date, expiry_date, channel) 
     VALUES ('DEMO001', 'vip', strftime('%s', 'now'), strftime('%s', 'now', '+30 days'), 'official')`,
     
    `INSERT INTO auth_codes (code, auth_type, start_date, expiry_date, channel) 
     VALUES ('TEST2024', 'standard', strftime('%s', 'now'), strftime('%s', 'now', '+365 days'), 'test')`
  ];
  
  for (const sql of initializationSQL) {
    if (sql.trim()) {
      await db.prepare(sql).run();
    }
  }
}

// API请求处理
async function handleAPIRequest(request, env, path) {
  const url = new URL(request.url);
  
  // 设置CORS头
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
  
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  
  try {
    let response;
    
    switch (path) {
      case '/api/config':
        if (request.method === 'GET') {
          response = await getSystemConfig(env.DB);
        } else if (request.method === 'PUT') {
          response = await updateSystemConfig(request, env.DB);
        } else {
          response = new Response(JSON.stringify({ error: '方法不允许' }), { status: 405 });
        }
        break;
        
      case '/api/verify':
        if (request.method === 'POST') {
          response = await verifyAuthCode(request, env.DB);
        } else {
          response = new Response(JSON.stringify({ error: '方法不允许' }), { status: 405 });
        }
        break;
        
      case '/api/admin/auth-codes':
        if (request.method === 'GET') {
          response = await getAuthCodes(env.DB);
        } else if (request.method === 'POST') {
          response = await addAuthCode(request, env.DB);
        } else {
          response = new Response(JSON.stringify({ error: '方法不允许' }), { status: 405 });
        }
        break;
        
      case '/api/external/verify':
        if (request.method === 'POST') {
          response = await externalVerify(request, env.DB);
        } else {
          response = new Response(JSON.stringify({ error: '方法不允许' }), { status: 405 });
        }
        break;
        
      default:
        response = new Response(JSON.stringify({ error: '接口不存在' }), { status: 404 });
    }
    
    // 添加CORS头到响应
    for (const [key, value] of Object.entries(corsHeaders)) {
      response.headers.set(key, value);
    }
    
    return response;
    
  } catch (error) {
    const errorResponse = new Response(JSON.stringify({ 
      success: false, 
      error: error.message 
    }), { 
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
    
    for (const [key, value] of Object.entries(corsHeaders)) {
      errorResponse.headers.set(key, value);
    }
    
    return errorResponse;
  }
}

// 获取系统配置
async function getSystemConfig(db) {
  const config = await db.prepare(
    'SELECT page_name, page_title FROM system_config WHERE id = 1'
  ).first();
  
  return new Response(JSON.stringify({ success: true, data: config }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 更新系统配置
async function updateSystemConfig(request, db) {
  const { page_name, page_title } = await request.json();
  
  await db.prepare(
    'UPDATE system_config SET page_name = ?, page_title = ?, updated_at = ? WHERE id = 1'
  ).bind(page_name, page_title, Math.floor(Date.now() / 1000)).run();
  
  return new Response(JSON.stringify({ 
    success: true, 
    message: '配置更新成功' 
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 验证授权码
async function verifyAuthCode(request, db) {
  const { code } = await request.json();
  
  const result = await db.prepare(
    `SELECT code, auth_type, start_date, expiry_date, channel, is_active 
     FROM auth_codes 
     WHERE code = ? AND is_active = 1`
  ).bind(code).first();
  
  if (!result) {
    return new Response(JSON.stringify({ 
      success: true, 
      valid: false, 
      message: '授权码无效或已失效' 
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  const currentTime = Math.floor(Date.now() / 1000);
  const isValid = currentTime >= result.start_date && currentTime <= result.expiry_date;
  
  return new Response(JSON.stringify({
    success: true,
    valid: isValid,
    data: {
      code: result.code,
      auth_type: result.auth_type,
      start_date: result.start_date,
      expiry_date: result.expiry_date,
      channel: result.channel,
      is_active: !!result.is_active
    },
    message: isValid ? '授权码有效' : '授权码已过期'
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 获取所有授权码
async function getAuthCodes(db) {
  const { results } = await db.prepare(
    `SELECT id, code, auth_type, start_date, expiry_date, channel, is_active, created_at 
     FROM auth_codes 
     ORDER BY created_at DESC`
  ).all();
  
  return new Response(JSON.stringify({ success: true, data: results }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 添加授权码
async function addAuthCode(request, db) {
  const { code, auth_type, start_date, expiry_date, channel } = await request.json();
  
  await db.prepare(
    `INSERT INTO auth_codes (code, auth_type, start_date, expiry_date, channel) 
     VALUES (?, ?, ?, ?, ?)`
  ).bind(code, auth_type, start_date, expiry_date, channel).run();
  
  return new Response(JSON.stringify({ 
    success: true, 
    message: '授权码添加成功' 
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 外部API验证
async function externalVerify(request, db) {
  const { code, api_key } = await request.json();
  
  // 简单的API密钥验证
  if (api_key !== 'your-secret-api-key') {
    return new Response(JSON.stringify({ 
      success: false, 
      error: '无效的API密钥' 
    }), { 
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  const result = await db.prepare(
    `SELECT code, auth_type, start_date, expiry_date, channel, is_active 
     FROM auth_codes 
     WHERE code = ? AND is_active = 1`
  ).bind(code).first();
  
  if (!result) {
    return new Response(JSON.stringify({ success: true, valid: false }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
  
  const currentTime = Math.floor(Date.now() / 1000);
  const isValid = currentTime >= result.start_date && currentTime <= result.expiry_date;
  
  return new Response(JSON.stringify({
    success: true,
    valid: isValid,
    data: {
      code: result.code,
      auth_type: result.auth_type,
      start_date: result.start_date,
      expiry_date: result.expiry_date,
      channel: result.channel
    }
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
}

// 前端页面服务
async function serveFrontend(request, env, path) {
  const config = await env.DB.prepare(
    'SELECT page_name, page_title FROM system_config WHERE id = 1'
  ).first();
  
  const pageConfig = config || {
    page_name: '授权验证系统',
    page_title: '授权码验证平台'
  };
  
  if (path === '/admin') {
    return serveAdminPage(pageConfig);
  }
  
  return serveMainPage(pageConfig);
}

// 主页面HTML
function serveMainPage(config) {
  const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${config.page_title}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh; display: flex; align-items: center; justify-content: center;
            padding: 20px;
        }
        .container { 
            background: white; padding: 40px; border-radius: 20px; 
            box-shadow: 0 20px 40px rgba(0,0,0,0.1); max-width: 500px; width: 100%;
        }
        h1 { color: #333; margin-bottom: 10px; text-align: center; }
        .subtitle { color: #666; text-align: center; margin-bottom: 30px; }
        .input-group { margin-bottom: 20px; }
        input { 
            width: 100%; padding: 15px; border: 2px solid #e1e5e9; 
            border-radius: 10px; font-size: 16px; transition: border-color 0.3s;
        }
        input:focus { outline: none; border-color: #667eea; }
        button { 
            width: 100%; padding: 15px; background: #667eea; color: white;
            border: none; border-radius: 10px; font-size: 16px; cursor: pointer;
            transition: background 0.3s;
        }
        button:hover { background: #764ba2; }
        .result { 
            margin-top: 20px; padding: 15px; border-radius: 10px; 
            display: none;
        }
        .success { background: #d4edda; color: #155724; border: 1px solid #c3e6cb; }
        .error { background: #f8d7da; color: #721c24; border: 1px solid #f5c6cb; }
        .info-grid { 
            display: grid; grid-template-columns: 1fr 1fr; gap: 10px; 
            margin-top: 15px;
        }
        .info-item { padding: 10px; background: rgba(255,255,255,0.5); border-radius: 5px; }
        .admin-link { 
            text-align: center; margin-top: 20px; 
        }
        .admin-link a { color: #667eea; text-decoration: none; }
    </style>
</head>
<body>
    <div class="container">
        <h1>${config.page_name}</h1>
        <div class="subtitle">${config.page_title}</div>
        
        <div class="input-group">
            <input type="text" id="authCode" placeholder="请输入授权码" />
        </div>
        <button onclick="verifyCode()">验证授权码</button>
        
        <div id="result" class="result"></div>
        
        <div class="admin-link">
            <a href="/admin">管理后台</a>
        </div>
    </div>

    <script>
        async function verifyCode() {
            const code = document.getElementById('authCode').value;
            const resultDiv = document.getElementById('result');
            
            if (!code) {
                showResult('请输入授权码', 'error');
                return;
            }
            
            try {
                const response = await fetch('/api/verify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ code })
                });
                
                const data = await response.json();
                
                if (data.success) {
                    if (data.valid) {
                        const infoHtml = \`
                            <div class="info-grid">
                                <div class="info-item"><strong>授权状态:</strong> 有效</div>
                                <div class="info-item"><strong>授权类型:</strong> \${data.data.auth_type}</div>
                                <div class="info-item"><strong>起始日期:</strong> \${new Date(data.data.start_date * 1000).toLocaleDateString()}</div>
                                <div class="info-item"><strong>失效日期:</strong> \${new Date(data.data.expiry_date * 1000).toLocaleDateString()}</div>
                                <div class="info-item"><strong>授权渠道:</strong> \${data.data.channel}</div>
                            </div>
                        \`;
                        showResult(\`✅ \${data.message}\${infoHtml}\`, 'success');
                    } else {
                        showResult(\`❌ \${data.message}\`, 'error');
                    }
                } else {
                    showResult(\`❌ 验证失败: \${data.error}\`, 'error');
                }
            } catch (error) {
                showResult('❌ 网络错误，请重试', 'error');
            }
        }
        
        function showResult(message, type) {
            const resultDiv = document.getElementById('result');
            resultDiv.innerHTML = message;
            resultDiv.className = 'result ' + type;
            resultDiv.style.display = 'block';
        }
        
        // 支持回车键验证
        document.getElementById('authCode').addEventListener('keypress', function(e) {
            if (e.key === 'Enter') verifyCode();
        });
    </script>
</body>
</html>`;
  
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

// 管理后台HTML
function serveAdminPage(config) {
  const html = `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>管理后台 - ${config.page_title}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { 
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
            background: #f5f5f5; padding: 20px;
        }
        .container { max-width: 1200px; margin: 0 auto; }
        header { background: white; padding: 20px; border-radius: 10px; margin-bottom: 20px; }
        h1 { color: #333; }
        .tabs { display: flex; margin: 20px 0; }
        .tab { padding: 10px 20px; background: #e9ecef; cursor: pointer; margin-right: 5px; }
        .tab.active { background: #007bff; color: white; }
        .tab-content { display: none; }
        .tab-content.active { display: block; }
        .card { background: white; padding: 20px; border-radius: 10px; margin-bottom: 20px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { padding: 12px; text-align: left; border-bottom: 1px solid #dee2e6; }
        th { background: #f8f9fa; }
        .form-group { margin-bottom: 15px; }
        label { display: block; margin-bottom: 5px; font-weight: bold; }
        input, select { 
            width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 5px; 
        }
        button { 
            padding: 10px 20px; background: #007bff; color: white; 
            border: none; border-radius: 5px; cursor: pointer;
        }
        button:hover { background: #0056b3; }
        .back-link { margin-top: 20px; }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <h1>管理后台 - ${config.page_name}</h1>
        </header>
        
        <div class="tabs">
            <div class="tab active" onclick="showTab('config')">系统配置</div>
            <div class="tab" onclick="showTab('codes')">授权码管理</div>
            <div class="tab" onclick="showTab('add')">添加授权码</div>
        </div>
        
        <div id="config" class="tab-content active">
            <div class="card">
                <h3>系统配置</h3>
                <div class="form-group">
                    <label>页面名称</label>
                    <input type="text" id="pageName" value="${config.page_name}" />
                </div>
                <div class="form-group">
                    <label>页面标题</label>
                    <input type="text" id="pageTitle" value="${config.page_title}" />
                </div>
                <button onclick="updateConfig()">更新配置</button>
            </div>
        </div>
        
        <div id="codes" class="tab-content">
            <div class="card">
                <h3>授权码列表</h3>
                <table id="codesTable">
                    <thead>
                        <tr>
                            <th>授权码</th><th>类型</th><th>起始日期</th><th>失效日期</th><th>渠道</th><th>状态</th>
                        </tr>
                    </thead>
                    <tbody></tbody>
                </table>
            </div>
        </div>
        
        <div id="add" class="tab-content">
            <div class="card">
                <h3>添加新授权码</h3>
                <div class="form-group">
                    <label>授权码</label>
                    <input type="text" id="newCode" />
                </div>
                <div class="form-group">
                    <label>授权类型</label>
                    <select id="authType">
                        <option value="standard">标准</option>
                        <option value="vip">VIP</option>
                        <option value="premium">高级</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>起始日期</label>
                    <input type="datetime-local" id="startDate" />
                </div>
                <div class="form-group">
                    <label>失效日期</label>
                    <input type="datetime-local" id="expiryDate" />
                </div>
                <div class="form-group">
                    <label>渠道</label>
                    <input type="text" id="channel" value="official" />
                </div>
                <button onclick="addAuthCode()">添加授权码</button>
            </div>
        </div>
        
        <div class="back-link">
            <a href="/">返回首页</a>
        </div>
    </div>

    <script>
        function showTab(tabName) {
            document.querySelectorAll('.tab').forEach(tab => tab.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            
            event.target.classList.add('active');
            document.getElementById(tabName).classList.add('active');
            
            if (tabName === 'codes') {
                loadAuthCodes();
            }
        }
        
        async function updateConfig() {
            const pageName = document.getElementById('pageName').value;
            const pageTitle = document.getElementById('pageTitle').value;
            
            try {
                const response = await fetch('/api/config', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ page_name: pageName, page_title: pageTitle })
                });
                
                const data = await response.json();
                alert(data.success ? '配置更新成功' : '更新失败: ' + data.error);
            } catch (error) {
                alert('更新失败: ' + error.message);
            }
        }
        
        async function loadAuthCodes() {
            try {
                const response = await fetch('/api/admin/auth-codes');
                const data = await response.json();
                
                const tbody = document.querySelector('#codesTable tbody');
                tbody.innerHTML = '';
                
                data.data.forEach(item => {
                    const row = tbody.insertRow();
                    row.innerHTML = \`
                        <td>\${item.code}</td>
                        <td>\${item.auth_type}</td>
                        <td>\${new Date(item.start_date * 1000).toLocaleDateString()}</td>
                        <td>\${new Date(item.expiry_date * 1000).toLocaleDateString()}</td>
                        <td>\${item.channel}</td>
                        <td>\${item.is_active ? '有效' : '无效'}</td>
                    \`;
                });
            } catch (error) {
                console.error('加载授权码失败:', error);
            }
        }
        
        async function addAuthCode() {
            const code = document.getElementById('newCode').value;
            const authType = document.getElementById('authType').value;
            const startDate = new Date(document.getElementById('startDate').value).getTime() / 1000;
            const expiryDate = new Date(document.getElementById('expiryDate').value).getTime() / 1000;
            const channel = document.getElementById('channel').value;
            
            if (!code) {
                alert('请输入授权码');
                return;
            }
            
            try {
                const response = await fetch('/api/admin/auth-codes', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        code, auth_type: authType, 
                        start_date: startDate, expiry_date: expiryDate, 
                        channel
                    })
                });
                
                const data = await response.json();
                if (data.success) {
                    alert('授权码添加成功');
                    document.getElementById('newCode').value = '';
                    showTab('codes');
                } else {
                    alert('添加失败: ' + data.error);
                }
            } catch (error) {
                alert('添加失败: ' + error.message);
            }
        }
        
        // 设置默认日期
        const now = new Date();
        const oneYearLater = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
        
        document.getElementById('startDate').value = now.toISOString().slice(0, 16);
        document.getElementById('expiryDate').value = oneYearLater.toISOString().slice(0, 16);
        
        // 初始加载授权码列表
        loadAuthCodes();
    </script>
</body>
</html>`;
  
  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}
