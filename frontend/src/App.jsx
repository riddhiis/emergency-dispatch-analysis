import { useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import * as XLSX from 'xlsx'
import { Loader } from '@googlemaps/js-api-loader'
import { MarkerClusterer } from '@googlemaps/markerclusterer'
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, Bell, ChevronLeft, ChevronRight, Clock3, Download, FileBarChart,
  FileCheck2, Filter, LayoutDashboard, MapPin, Menu, RefreshCw, Search,
  ShieldCheck, Siren, Table2, Upload, UserRound, X, Plus, Database, GitCompareArrows
} from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts'

const API = import.meta.env.DEV ? 'http://localhost:5000/api' : '/api'
const COLORS = ['#2563EB', '#16A34A', '#F59E0B', '#DC2626', '#64748B', '#8B5CF6']

async function getJSON(path, params = {}) {
  const query = new URLSearchParams(params).toString()
  const response = await fetch(`${API}${path}${query ? `?${query}` : ''}`)
  if (!response.ok) throw new Error(`API request failed (${response.status})`)
  return response.json()
}

function useApi(path, params = {}, refreshKey = 0) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const key = JSON.stringify(params)

  useEffect(() => {
    let active = true
    setLoading(true)
    getJSON(path, params)
      .then((value) => { if (active) { setData(value); setError('') } })
      .catch((reason) => { if (active) setError(reason.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path, key, refreshKey])

  return { data, loading, error }
}

function formatNumber(value, digits = 0) {
  return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: digits })
}

function formatMinutes(value) {
  return value == null ? '—' : `${formatNumber(value, 1)} min`
}

function PageHeader({ title, subtitle }) {
  return (
    <div className="page-heading">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    </div>
  )
}

function Card({ title, value, detail, icon: Icon, tone = 'blue' }) {
  return (
    <article className="kpi-card">
      <div className={`kpi-icon ${tone}`}>{Icon && <Icon size={20} />}</div>
      <div><p>{title}</p><strong>{value}</strong>{detail && <span>{detail}</span>}</div>
    </article>
  )
}

function ChartCard({ title, subtitle, children, className = '' }) {
  return (
    <article className={`panel chart-panel ${className}`}>
      <div className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>
      <div className="chart-wrap">{children}</div>
    </article>
  )
}

function StatusBadge({ status }) {
  const valid = status === 'Valid'
  return <span className={`badge ${valid ? 'valid' : 'invalid'}`}>{status || 'Unknown'}</span>
}

function Dashboard({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/dashboard', filters, refreshKey)
  const [selectedMap,setSelectedMap] = useState(null)
  if (loading) return <div className="loading">Loading dashboard...</div>
  if (error) return <div className="error-state">{error}</div>
  if (!data) return null

  const k = data.kpis
  const activeMap = selectedMap || data.map_records?.[0]
  return (
    <>
      <PageHeader title="Operations Dashboard" subtitle="Emergency call intake and response performance overview" />
      <section className="kpi-grid">
        <Card title="Total Emergency Calls" value={formatNumber(k.total_calls)} detail="Records in selected period" icon={Siren} />
        <Card title="Total Units Dispatched" value={formatNumber(k.units)} detail="Unique unit identifiers" icon={Activity} tone="green" />
        <Card title="Avg. Dispatch Time" value={formatMinutes(k.avg_dispatch)} detail="Call received to dispatch" icon={Clock3} tone="orange" />
        <Card title="Avg. Arrival Time" value={formatMinutes(k.avg_arrival)} detail="Dispatch to arrival" icon={MapPin} tone="green" />
        <Card title="Valid Records" value={formatNumber(k.valid_records)} detail={`${formatNumber(data.insights.valid_percentage, 1)}% of records`} icon={ShieldCheck} tone="green" />
        <Card title="Excluded Records" value={formatNumber(k.excluded_records)} detail="Retained for validation review" icon={X} tone="red" />
      </section>

      <section className="chart-grid">
        <ChartCard title="Emergency Calls Over Time" subtitle="Daily call volume" className="wide">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.calls_over_time}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="date" tick={{fontSize:11}}/><YAxis allowDecimals={false}/><Tooltip/><Line type="monotone" dataKey="count" name="Calls" stroke="#2563EB" strokeWidth={3} dot={false}/></LineChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Incident Categories">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={data.category_distribution} dataKey="count" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={2}>{data.category_distribution.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}</Pie><Tooltip/><Legend/></PieChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Average Response by Category" className="wide">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.response_by_category} layout="vertical"><CartesianGrid stroke="#EDF1F7" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="name" width={80}/><Tooltip/><Bar dataKey="value" name="Minutes" fill="#2563EB" radius={[0,5,5,0]}/></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Call Volume by Location">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.calls_by_location}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" name="Calls" fill="#16A34A" radius={[5,5,0,0]}/></BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Incident Location Summary">
          {activeMap ? <div className="dashboard-location-map"><iframe title={`Incident map for ${activeMap.location}`} src={`https://www.google.com/maps?q=${activeMap.latitude},${activeMap.longitude}&z=14&output=embed`} referrerPolicy="no-referrer-when-downgrade"/><div className="dashboard-map-caption"><b>{activeMap.location}</b><span>{formatNumber(data.map_records?.length)} displayed incident locations</span></div></div> : <div className="loading compact">No mapped incidents</div>}
        </ChartCard>
        <ChartCard title="Data Quality Overview">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={data.quality_overview} dataKey="count" nameKey="status" innerRadius="58%" outerRadius="82%">{data.quality_overview.map((_, i) => <Cell key={i} fill={i === 0 ? '#16A34A' : i === 1 ? '#F59E0B' : '#DC2626'}/>)}</Pie><Tooltip/><Legend/></PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </section>

      <section className="bottom-grid">
        <article className="panel table-panel">
          <div className="panel-head"><div><h2>Recent Incidents</h2><p>Latest records in the selected period</p></div><NavLink className="text-button" to="/incidents">View all</NavLink></div>
          <div className="table-scroll"><table><thead><tr><th>Call ID</th><th>Type</th><th>Location</th><th>Call time</th><th>Status</th></tr></thead><tbody>{data.recent_incidents.map((row) => <tr key={row.call_id}><td className="mono">{row.call_id}</td><td>{row.incident_type}</td><td>{row.location}</td><td>{row.call_time || '—'}</td><td><StatusBadge status={row.validation_status}/></td></tr>)}</tbody></table></div>
        </article>
        <article className="panel insights-panel">
          <div className="panel-head"><div><h2>Automatic Insights</h2><p>Calculated from current records</p></div></div>
          <ul>
            <li><strong>{data.insights.most_common_category?.name || '—'}</strong><span>Most frequent incident category</span></li>
            <li><strong>{data.insights.top_location?.name || '—'}</strong><span>Highest call volume location</span></li>
            <li><strong>{data.insights.longest_response_category?.name || '—'}</strong><span>Longest average response category</span></li>
          </ul>
        </article>
      </section>
    </>
  )
}

function Incidents({ filters, refreshKey }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('call_time')
  const [direction, setDirection] = useState('desc')
  const [selected, setSelected] = useState(null)
  const navigate = useNavigate()
  const params = { ...filters, search, page, per_page: 20, sort, direction }
  const { data, loading, error } = useApi('/incidents', params, refreshKey)

  const changeSort = (column) => {
    if (sort === column) setDirection(direction === 'asc' ? 'desc' : 'asc')
    else { setSort(column); setDirection('asc') }
  }

  const download = () => {
    const query = new URLSearchParams(filters).toString()
    window.open(`${API}/export${query ? `?${query}` : ''}`, '_blank')
  }

  return (
    <>
      <PageHeader title="Incident Records" subtitle="Search, filter, inspect, and export emergency records" />
      <article className="panel table-panel full-table">
        <div className="table-toolbar">
          <label className="search-box"><Search size={16}/><input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} placeholder="Search by Call ID"/></label>
          <button className="secondary-button" onClick={download}><Download size={16}/> Export CSV</button>
        </div>
        {loading ? <div className="loading compact">Loading records...</div> : error ? <div className="error-state">{error}</div> : (
          <>
            <div className="table-scroll"><table><thead><tr>{[['call_id','Call ID'],['call_time','Call Time'],['dispatch_time','Dispatch'],['arrival_time','Arrival'],['incident_type','Type'],['location','Location'],['severity','Severity'],['dispatch_interval','Dispatch min'],['arrival_interval','Arrival min'],['total_response_time','Total min'],['validation_status','Status']].map(([key,label]) => <th key={key} onClick={() => changeSort(key)}>{label} {sort === key ? (direction === 'asc' ? '↑' : '↓') : ''}</th>)}</tr></thead>
              <tbody>{data?.items.map((row) => <tr key={row.id} onClick={() => setSelected(row)}><td className="mono">{row.call_id}</td><td>{row.call_time || '—'}</td><td>{row.dispatch_time || '—'}</td><td>{row.arrival_time || '—'}</td><td>{row.incident_type}</td><td>{row.location}</td><td>{row.severity}</td><td>{row.dispatch_interval == null ? '—' : formatNumber(row.dispatch_interval,1)}</td><td>{row.arrival_interval == null ? '—' : formatNumber(row.arrival_interval,1)}</td><td>{row.total_response_time == null ? '—' : formatNumber(row.total_response_time,1)}</td><td><StatusBadge status={row.validation_status}/></td></tr>)}</tbody></table></div>
            <div className="pagination"><span>{formatNumber(data?.total)} records</span><div><button disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={16}/></button><span>Page {page} of {data?.pages}</span><button disabled={page >= data?.pages} onClick={() => setPage(page + 1)}><ChevronRight size={16}/></button></div></div>
          </>
        )}
      </article>
      {selected && <div className="drawer-backdrop" onMouseDown={() => setSelected(null)}><aside className="detail-drawer" onMouseDown={(e) => e.stopPropagation()}><div className="drawer-head"><div><p>Incident detail</p><h2>{selected.call_id}</h2></div><button onClick={() => setSelected(null)}><X size={18}/></button></div><StatusBadge status={selected.validation_status}/><dl><dt>Incident type</dt><dd>{selected.incident_type}</dd><dt>Location</dt><dd>{selected.location}</dd><dt>Severity</dt><dd>{selected.severity}</dd><dt>Unit</dt><dd>{selected.unit_id || '—'}</dd></dl><h3>Event timeline</h3><div className="timeline"><div><span/><b>Call received</b><small>{selected.call_time || 'Missing timestamp'}</small></div><div><span/><b>Unit dispatched</b><small>{selected.dispatch_time || 'Missing timestamp'}</small></div><div><span/><b>Unit arrived</b><small>{selected.arrival_time || 'Missing timestamp'}</small></div></div><h3>Calculated intervals</h3><div className="interval-grid"><div><span>Dispatch</span><b>{formatMinutes(selected.dispatch_interval)}</b></div><div><span>Arrival</span><b>{formatMinutes(selected.arrival_interval)}</b></div><div><span>Total</span><b>{formatMinutes(selected.total_response_time)}</b></div></div>{selected.error_description && <div className="validation-note"><strong>Validation result</strong><p>{selected.error_description}</p><p>{selected.exclusion_reason}</p></div>}<button className="primary-button" onClick={() => navigate('/data-quality')}>Review data quality</button></aside></div>}
    </>
  )
}

function SimpleResponse({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/response-analysis', filters, refreshKey)
  if (loading) return <div className="loading">Loading response analysis...</div>
  if (error) return <div className="error-state">{error}</div>
  const s = data.stats
  return (
    <>
      <PageHeader title="Response Time Analysis" subtitle="Valid-record response performance and interval comparisons" />
      <section className="kpi-grid compact-grid"><Card title="Average Dispatch" value={formatMinutes(s.avg_dispatch)} icon={Clock3}/><Card title="Average Arrival" value={formatMinutes(s.avg_arrival)} icon={Activity} tone="green"/><Card title="Average Total" value={formatMinutes(s.avg_total)} icon={Siren} tone="orange"/><Card title="Minimum Total" value={formatMinutes(s.min_total)} icon={ChevronLeft} tone="green"/><Card title="Maximum Total" value={formatMinutes(s.max_total)} icon={ChevronRight} tone="red"/></section>
      <section className="chart-grid"><ChartCard title="Response Time by Category" className="wide"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.by_category}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="name"/><YAxis/><Tooltip/><Legend/><Bar dataKey="dispatch" name="Dispatch min" fill="#2563EB"/><Bar dataKey="arrival" name="Arrival min" fill="#16A34A"/><Bar dataKey="total" name="Total min" fill="#F59E0B"/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Response Time Trend"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.trend}><CartesianGrid stroke="#EDF1F7"/><XAxis dataKey="date"/><YAxis/><Tooltip/><Line dataKey="value" name="Minutes" stroke="#2563EB" strokeWidth={3} dot={false}/></LineChart></ResponsiveContainer></ChartCard></section>
      <section className="bottom-grid"><article className="panel"><div className="panel-head"><h2>Fastest valid incidents</h2></div><div className="record-list">{data.fastest.map((r) => <div key={r.call_id}><b>{r.call_id}</b><span>{r.location} · {r.incident_type}</span><strong>{formatMinutes(r.total_response_time)}</strong></div>)}</div></article><article className="panel"><div className="panel-head"><h2>Slowest valid incidents</h2></div><div className="record-list">{data.slowest.map((r) => <div key={r.call_id}><b>{r.call_id}</b><span>{r.location} · {r.incident_type}</span><strong className="critical">{formatMinutes(r.total_response_time)}</strong></div>)}</div></article></section>
    </>
  )
}

function IncidentAnalysis({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/incident-analysis', filters, refreshKey)
  if (loading) return <div className="loading">Loading incident analysis...</div>
  if (error) return <div className="error-state">{error}</div>
  return (<><PageHeader title="Incident Analysis" subtitle="Category, severity, location, time, and weekday incident patterns"/><section className="kpi-grid">{data.categories.slice(0,5).map((row,i)=><Card key={row.name} title={`${row.name} Incidents`} value={formatNumber(row.count)} detail={`${formatMinutes(row.response)} avg. response`} icon={Siren} tone={['blue','orange','green','red','gray'][i]}/>)}</section><section className="chart-grid"><ChartCard title="Category Distribution" className="wide"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.categories}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="name"/><YAxis/><Tooltip/><Bar dataKey="count" name="Incidents" fill="#2563EB" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Severity Distribution"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.severity} dataKey="count" nameKey="name" innerRadius="55%" outerRadius="82%">{data.severity.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}</Pie><Tooltip/><Legend/></PieChart></ResponsiveContainer></ChartCard><ChartCard title="Incidents by Area" className="wide"><ResponsiveContainer width="100%" height="100%"><BarChart data={(data.location_counts || []).slice(0,10)} layout="vertical"><CartesianGrid stroke="#EDF1F7" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="name" width={90}/><Tooltip/><Bar dataKey="count" name="Incidents" fill="#16A34A" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Peak Emergency Hours"><ResponsiveContainer width="100%" height="100%"><BarChart data={(data.hourly||[]).slice(0,12)}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="hour"/><YAxis/><Tooltip/><Bar dataKey="count" name="Incidents" fill="#F59E0B" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Weekday versus Weekend"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.weekday||[]} dataKey="count" nameKey="name" innerRadius="55%" outerRadius="82%">{(data.weekday||[]).map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}</Pie><Tooltip/><Legend/></PieChart></ResponsiveContainer></ChartCard><ChartCard title="Year-wise Incident Trend"><ResponsiveContainer width="100%" height="100%"><LineChart data={data.year_trends||[]}><CartesianGrid stroke="#EDF1F7"/><XAxis dataKey="year"/><YAxis/><Tooltip/><Line dataKey="count" name="Incidents" stroke="#2563EB" strokeWidth={3} dot={false}/></LineChart></ResponsiveContainer></ChartCard></section></>)
}

function LocationAnalysis({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/location-analysis', filters, refreshKey)
  if (loading) return <div className="loading">Loading location analysis...</div>
  if (error) return <div className="error-state">{error}</div>
  const [selected,setSelected] = useState(null)
  const categoryColors = {Medical:'#2563EB',Fire:'#DC2626',Accident:'#F59E0B',Crime:'#7C3AED',Other:'#64748B'}
  const active = selected || data.map_records?.[0]
  const center = active ? [Number(active.latitude),Number(active.longitude)] : [18.5204,73.8567]
  return (<><PageHeader title="Location Analysis" subtitle="Area-level call volume, interactive Leaflet map, and incident selection"/><section className="location-grid"><article className="panel map-panel"><div className="panel-head"><div><h2>Incident Hotspots</h2><p>Select a marker or incident to inspect details</p></div></div>{data.map_records?.length ? <MapContainer center={center} zoom={12} scrollWheelZoom className="leaflet-map"><TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/> {(data.map_records||[]).slice(0,500).map(row=><CircleMarker key={row.call_id} center={[Number(row.latitude),Number(row.longitude)]} radius={7} pathOptions={{color:'#FFFFFF',weight:1,fillColor:categoryColors[row.incident_type]||'#64748B',fillOpacity:.9}} eventHandlers={{click:()=>setSelected(row)}}><Popup><b>{row.call_id}</b><br/>Category: {row.incident_type}<br/>Location: {row.location}<br/>Response: {formatMinutes(row.total_response_time)}</Popup></CircleMarker>)}</MapContainer> : <div className="loading compact">No mapped incidents</div>}</article><article className="panel incident-picker"><div className="panel-head"><div><h2>Incidents</h2><p>{formatNumber(data.map_records?.length)} mapped records</p></div></div><div className="incident-picker-list">{(data.map_records || []).map((row)=><button key={row.call_id} className={active?.call_id===row.call_id?'active':''} onClick={()=>setSelected(row)}><span><b>{row.call_id}</b><small>{row.location} · {row.incident_type}</small></span><strong>{formatMinutes(row.total_response_time)}</strong></button>)}</div></article></section><section className="chart-grid"><ChartCard title="Top Locations by Call Volume" className="wide"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.locations.slice(0,10)}><CartesianGrid stroke="#EDF1F7" vertical={false}/><XAxis dataKey="name" tick={{fontSize:10}}/><YAxis/><Tooltip/><Bar dataKey="calls" name="Calls" fill="#2563EB" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer></ChartCard><ChartCard title="Average Response by Location"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.locations.slice(0,8)} layout="vertical"><CartesianGrid stroke="#EDF1F7" horizontal={false}/><XAxis type="number"/><YAxis type="category" dataKey="name" width={90}/><Tooltip/><Bar dataKey="response" name="Minutes" fill="#16A34A" radius={[0,5,5,0]}/></BarChart></ResponsiveContainer></ChartCard></section><article className="panel table-panel"><div className="panel-head"><h2>Location Performance</h2></div><div className="table-scroll"><table><thead><tr><th>Location</th><th>Total calls</th><th>Avg dispatch</th><th>Avg arrival</th><th>Avg response</th></tr></thead><tbody>{data.locations.map((row)=><tr key={row.name}><td>{row.name}</td><td>{formatNumber(row.calls)}</td><td>{formatMinutes(row.dispatch)}</td><td>{formatMinutes(row.arrival)}</td><td>{formatMinutes(row.response)}</td></tr>)}</tbody></table></div></article></>)
}

function TodayIncidentModal({ open, onClose, onSaved }) {
  const [form,setForm] = useState({ call_id:'',call_time:'',dispatch_time:'',arrival_time:'',incident_type:'Medical',location:'Pune City',severity:'Medium',unit_id:'',latitude:'',longitude:'' })
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  if (!open) return null

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const response = await fetch(`${API}/incidents/create`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)})
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not add incident')
      onSaved(data.message)
      setForm({ call_id:'',call_time:'',dispatch_time:'',arrival_time:'',incident_type:'Medical',location:'Pune City',severity:'Medium',unit_id:'',latitude:'',longitude:'' })
      onClose()
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  return <div className="drawer-backdrop" onMouseDown={onClose}><aside className="detail-drawer entry-drawer" onMouseDown={e=>e.stopPropagation()}><div className="drawer-head"><div><p>Current incident</p><h2>Add today's incident</h2></div><button onClick={onClose}><X size={18}/></button></div><form className="entry-form" onSubmit={submit}><label>Incident ID<input required value={form.call_id} onChange={e=>setForm({...form,call_id:e.target.value})} placeholder="INC20261130001"/></label><label>Call received<input required type="datetime-local" value={form.call_time} onChange={e=>setForm({...form,call_time:e.target.value.replace('T',' ')})}/></label><div className="entry-row"><label>Dispatch time<input type="datetime-local" value={form.dispatch_time.replace(' ', 'T')} onChange={e=>setForm({...form,dispatch_time:e.target.value.replace('T',' ')})}/></label><label>Arrival time<input type="datetime-local" value={form.arrival_time.replace(' ', 'T')} onChange={e=>setForm({...form,arrival_time:e.target.value.replace('T',' ')})}/></label></div><div className="entry-row"><label>Category<select value={form.incident_type} onChange={e=>setForm({...form,incident_type:e.target.value})}>{['Medical','Fire','Accident','Crime','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Severity<select value={form.severity} onChange={e=>setForm({...form,severity:e.target.value})}>{['Low','Medium','High','Critical'].map(v=><option key={v}>{v}</option>)}</select></label></div><div className="entry-row"><label>Location<select value={form.location} onChange={e=>setForm({...form,location:e.target.value})}>{['Pune City','Hadapsar','Kothrud','Hinjewadi','Wakad','Baner','Viman Nagar','Shivajinagar','Kharadi','Swargate','Pimpri-Chinchwad','Deccan'].map(v=><option key={v}>{v}</option>)}</select></label><label>Emergency unit<input value={form.unit_id} onChange={e=>setForm({...form,unit_id:e.target.value})} placeholder="UNIT-001"/></label></div><div className="entry-row"><label>Latitude<input type="number" step="any" value={form.latitude} onChange={e=>setForm({...form,latitude:e.target.value})}/></label><label>Longitude<input type="number" step="any" value={form.longitude} onChange={e=>setForm({...form,longitude:e.target.value})}/></label></div>{error&&<div className="auth-error">{error}</div>}<button className="primary-button entry-submit" disabled={busy}>{busy?'Saving...':'Add incident'}</button></form></aside></div>
}

function HistoricalDatabase({ filters, refreshKey }) {
  const [search,setSearch] = useState('')
  const [page,setPage] = useState(1)
  const {data,loading,error}=useApi('/historical-database',{...filters,search,page,per_page:50},refreshKey)
  return <><PageHeader title="Historical Database" subtitle="Search the structured SQLite incident archive"/><article className="panel table-panel full-table"><div className="table-toolbar"><label className="search-box"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Search incident, location, category"/></label></div>{loading?<div className="loading compact">Loading historical records...</div>:error?<div className="error-state">{error}</div>:<><div className="table-scroll"><table><thead><tr><th>Incident ID</th><th>Call received</th><th>Dispatch</th><th>Arrival</th><th>Category</th><th>Location</th><th>Severity</th><th>Unit</th><th>Coordinates</th><th>Status</th><th>Source</th><th>Import batch</th><th>Updated</th></tr></thead><tbody>{data.items.map(row=><tr key={row.id}><td className="mono">{row.call_id}</td><td>{row.call_time||'—'}</td><td>{row.dispatch_time||'—'}</td><td>{row.arrival_time||'—'}</td><td>{row.incident_type}</td><td>{row.location}</td><td>{row.severity}</td><td>{row.unit_id||'—'}</td><td>{row.latitude&&row.longitude?`${Number(row.latitude).toFixed(4)}, ${Number(row.longitude).toFixed(4)}`:'—'}</td><td><StatusBadge status={row.validation_status}/></td><td>{row.data_source||'—'}</td><td>{row.import_batch_id||'—'}</td><td>{row.last_updated_date||row.import_date||'—'}</td></tr>)}</tbody></table></div><div className="pagination"><span>{formatNumber(data.total)} records</span><div><button disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft size={16}/></button><span>Page {page}</span><button disabled={!data.items.length||data.items.length<50} onClick={()=>setPage(page+1)}><ChevronRight size={16}/></button></div></div></>}</article></>
}

function HistoricalComparison({ refreshKey }) {
  const [years,setYears]=useState(['2024','2025','2026'])
  const {data,loading,error}=useApi('/historical-comparison',{years:years.join(',')},refreshKey)
  const available=['2022','2023','2024','2025','2026']
  return <><PageHeader title="Historical Comparison" subtitle="Compare incident and response performance across selected years"/><article className="panel comparison-controls"><span>Compare years</span><div>{available.map(year=><label key={year}><input type="checkbox" checked={years.includes(year)} onChange={()=>setYears(years.includes(year)?years.filter(v=>v!==year):[...years,year].sort())}/>{year}</label>)}</div></article>{loading?<div className="loading">Loading comparisons...</div>:error?<div className="error-state">{error}</div>:<><section className="comparison-grid">{(data.years||[]).map(row=><article className="panel comparison-card" key={row.year}><h2>{row.year}</h2><div><span>Total incidents</span><b>{formatNumber(row.summary.total)}</b></div><div><span>Avg dispatch</span><b>{formatMinutes(row.summary.avg_dispatch)}</b></div><div><span>Avg arrival</span><b>{formatMinutes(row.summary.avg_arrival)}</b></div><div><span>Avg total</span><b>{formatMinutes(row.summary.avg_total)}</b></div></article>)}</section><section className="chart-grid"><ChartCard title="Monthly Incident Trends"><ResponsiveContainer width="100%" height="100%"><LineChart>{(data.years||[]).map((row,i)=><Line key={row.year} data={row.monthly.map(v=>({month:v.month,count:v.count}))} type="monotone" dataKey="count" name={row.year} stroke={COLORS[i%COLORS.length]} strokeWidth={2}/>)}</LineChart></ResponsiveContainer></ChartCard><ChartCard title="Incident Category Comparison"><ResponsiveContainer width="100%" height="100%"><BarChart>{(data.years||[]).map((row,i)=><Bar key={row.year} data={row.categories} dataKey="count" name={row.year} fill={COLORS[i%COLORS.length]}/>)}</BarChart></ResponsiveContainer></ChartCard></section></>}</>
}

function DataQuality({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/data-quality', filters, refreshKey)
  if (loading) return <div className="loading">Loading validation records...</div>
  if (error) return <div className="error-state">{error}</div>
  const s = data.stats
  return (<><PageHeader title="Data Quality & Validation" subtitle="Preserved records, validation problems, and exclusion reasons"/><section className="kpi-grid"><Card title="Records Processed" value={formatNumber(s.total)} icon={Table2}/><Card title="Valid Records" value={formatNumber(s.valid)} icon={FileCheck2} tone="green"/><Card title="Invalid Records" value={formatNumber(s.invalid)} icon={X} tone="red"/><Card title="Missing Timestamps" value={formatNumber(s.missing)} icon={Clock3} tone="orange"/><Card title="Duplicate Records" value={formatNumber(s.duplicate)} icon={RefreshCw} tone="red"/><Card title="Incomplete Records" value={formatNumber(s.incomplete)} icon={Filter} tone="orange"/></section><article className="panel table-panel full-table"><div className="panel-head"><div><h2>Validation Details</h2><p>Invalid records are preserved and marked for inspection</p></div></div><div className="table-scroll"><table><thead><tr><th>Call ID</th><th>Problem type</th><th>Affected column</th><th>Original timestamps</th><th>Reason</th><th>Status</th></tr></thead><tbody>{data.validation_rows.map((row,i)=><tr key={`${row.call_id}-${i}`}><td className="mono">{row.call_id || 'Missing'}</td><td>{row.error_type}</td><td>{row.affected_column}</td><td><small>{row.original_call_time || '—'}<br/>{row.original_dispatch_time || '—'}<br/>{row.original_arrival_time || '—'}</small></td><td>{row.exclusion_reason}</td><td><StatusBadge status={row.validation_status}/></td></tr>)}</tbody></table></div></article></>)
}

function LiveIncidentMap({ filters, refreshKey }) {
  const [preset,setPreset] = useState('all')
  const [month,setMonth] = useState('')
  const [year,setYear] = useState('')
  const [startDate,setStartDate] = useState('')
  const [endDate,setEndDate] = useState('')
  const [incidentType,setIncidentType] = useState('')
  const [severity,setSeverity] = useState('')
  const [location,setLocation] = useState('')
  const [status,setStatus] = useState('')
  const [heatmap,setHeatmap] = useState(true)
  const [cluster,setCluster] = useState(true)
  const mapElement = useState(null)
  const mapContainer = mapElement[0]
  const setMapContainer = mapElement[1]

  const mapFilters = {
    preset,month,year,start_date:startDate,end_date:endDate,
    incident_type:incidentType,location,severity,validation_status:status,
  }
  const cleanFilters = useMemo(() => Object.fromEntries(Object.entries(mapFilters).filter(([,value])=>value&&value!=='')), [preset,month,year,startDate,endDate,incidentType,severity,location,status])
  const {data,loading,error}=useApi('/map-incidents',cleanFilters,refreshKey)

  useEffect(() => {
    if (!mapContainer || !data) return
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
    if (!apiKey) return

    let clusterer
    let heatLayer
    let map

    const loader = new Loader({ apiKey, version:'weekly', libraries:['visualization','marker'] })
    loader.load().then(async () => {
      await google.maps.importLibrary('maps')
      await google.maps.importLibrary('visualization')
      map = new google.maps.Map(mapContainer, {center:{lat:18.5204,lng:73.8567},zoom:11,mapId:'EMERGENCY_DISPATCH_MAP'})
      const infoWindow = new google.maps.InfoWindow()
      const severityColors = {Critical:'#DC2626',High:'#F97316',Medium:'#FACC15',Low:'#16A34A'}
      const markers = (data.incidents||[]).map((incident) => {
        const marker = new google.maps.Marker({
          position:{lat:Number(incident.latitude),lng:Number(incident.longitude)},
          map,
          icon:{path:google.maps.SymbolPath.CIRCLE,fillColor:severityColors[incident.severity]||'#2563EB',fillOpacity:.95,strokeColor:'#FFFFFF',strokeWeight:2,scale:8},
          title:`${incident.call_id} - ${incident.location}`,
        })
        marker.addListener('click',()=>{
          infoWindow.setContent(`<div style="min-width:220px"><b>${incident.call_id}</b><br/><b>Category:</b> ${incident.incident_type}<br/><b>Location:</b> ${incident.location}<br/><b>Severity:</b> ${incident.severity}<br/><b>Call:</b> ${incident.call_time||'—'}<br/><b>Dispatch:</b> ${incident.dispatch_time||'—'}<br/><b>Arrival:</b> ${incident.arrival_time||'—'}<br/><b>Total response:</b> ${incident.total_response_time==null?'—':`${Number(incident.total_response_time).toFixed(1)} min`}<br/><b>Unit:</b> ${incident.unit_id||'—'}<br/><b>Status:</b> ${incident.validation_status}</div>`)
          infoWindow.open({anchor:marker,map})
        })
        return marker
      })
      if (cluster && markers.length) clusterer = new MarkerClusterer({markers,map})
      if (heatmap && data.incidents?.length) {
        heatLayer = new google.maps.visualization.HeatmapLayer({data:(data.incidents||[]).map(row=>({location:new google.maps.LatLng(Number(row.latitude),Number(row.longitude)),weight:row.severity==='Critical'?5:row.severity==='High'?4:row.severity==='Medium'?3:2})),map,radius:28,opacity:.65})
      }
    }).catch((reason)=>console.error('Google Maps failed to load',reason))

    return () => { if (clusterer) clusterer.clearMarkers(); if (heatLayer) heatLayer.setMap(null); if (map) map = null }
  }, [mapContainer,data,heatmap,cluster])

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY
  return <main className="live-map-page"><PageHeader title="Live Incident Map" subtitle="Interactive Google Maps incident and location analysis"/><section className="map-filter-panel"><label>Range<select value={preset} onChange={e=>{setPreset(e.target.value);setYear('');setMonth('');setStartDate('');setEndDate('')}}><option value="all">All time</option><option value="today">Today</option><option value="previous_year">Previous year</option><option value="current_year">Current year</option><option value="last_5_years">Last 5 years</option><option value="year">Select year</option><option value="month_year">Month and year</option><option value="custom">Custom dates</option></select></label>{(preset==='year'||preset==='month_year')&&<label>Year<input type="number" min="2007" max="2100" value={year} onChange={e=>setYear(e.target.value)} placeholder="2026"/></label>}{preset==='month_year'&&<label>Month<select value={month} onChange={e=>setMonth(e.target.value)}><option value="">Month</option>{['01','02','03','04','05','06','07','08','09','10','11','12'].map((v,i)=><option key={v} value={v}>{new Date(2026,i,1).toLocaleString('en',{month:'long'})}</option>)}</select></label>}{preset==='custom'&&<><label>Start<input type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></label><label>End<input type="date" value={endDate} onChange={e=>setEndDate(e.target.value)}/></label></>}<label>Category<select value={incidentType} onChange={e=>setIncidentType(e.target.value)}><option value="">All</option>{['Medical','Fire','Accident','Crime','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Severity<select value={severity} onChange={e=>setSeverity(e.target.value)}><option value="">All</option>{['Critical','High','Medium','Low'].map(v=><option key={v}>{v}</option>)}</select></label><label>Location<input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Pune area"/></label><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">All</option>{['Valid','Missing Timestamp','Invalid Sequence','Duplicate Record','Incomplete Record'].map(v=><option key={v}>{v}</option>)}</select></label><label className="map-toggle"><input type="checkbox" checked={heatmap} onChange={e=>setHeatmap(e.target.checked)}/> Heatmap</label><label className="map-toggle"><input type="checkbox" checked={cluster} onChange={e=>setCluster(e.target.checked)}/> Clustering</label></section><div className="map-summary"><b>{formatNumber(data?.total_displayed||0)}</b><span>incidents currently displayed</span></div>{!apiKey && <article className="api-key-panel"><MapPin size={22}/><div><h2>Google Maps API key required</h2><p>Create <code>.env.local</code> in the frontend and add <code>VITE_GOOGLE_MAPS_API_KEY=your_restricted_key</code>, then restart Vite.</p></div></article>}
  {apiKey && loading && <div className="loading">Loading incident locations...</div>}
  {apiKey && error && <div className="error-state">{error}</div>}
  {apiKey && !loading && !error && <><div ref={setMapContainer} className="google-live-map"/><article className="panel hotspot-panel"><h2>Incident concentrations</h2><div>{(data?.location_counts||[]).slice(0,10).map(row=><div key={row.name}><span>{row.name}</span><b>{formatNumber(row.count)}</b></div>)}</div></article></>}
</main>
}

function Reports({ filters, refreshKey }) {
  const { data, loading, error } = useApi('/reports', filters, refreshKey)
  const [notice, setNotice] = useState('')
  const download = () => { window.open(`${API}/export?${new URLSearchParams(filters).toString()}`, '_blank'); setNotice('CSV report download started') }
  const downloadExcel = async () => {
    const response = await fetch(`${API}/export?${new URLSearchParams(filters).toString()}`)
    const text = await response.text()
    const workbook = XLSX.read(text, { type:'string', FS:',' })
    XLSX.writeFile(workbook, 'emergency-dispatch-report.xlsx')
    setNotice('Excel report download started')
  }
  if (loading) return <div className="loading">Generating report...</div>
  if (error) return <div className="error-state">{error}</div>
  const k = data.dashboard.kpis
  const period = filters.start_date || filters.end_date ? `${filters.start_date || 'Earliest'} to ${filters.end_date || 'Latest'}` : filters.year ? `Year ${filters.year}` : 'All available dates'
  return (<><PageHeader title="Reports" subtitle={`Generated for ${period}${filters.location ? ` · ${filters.location}` : ''}${filters.incident_type ? ` · ${filters.incident_type}` : ''}`}/><div className="report-actions"><button className="secondary-button" onClick={download}><Download size={16}/> Download CSV</button><button className="secondary-button" onClick={downloadExcel}><Table2 size={16}/> Download Excel</button><button className="primary-button" onClick={() => window.print()}><FileBarChart size={16}/> Print / Save PDF</button></div>{notice && <div className="notice">{notice}</div>}<article className="report-sheet"><div className="report-brand"><Siren size={26}/><div><p>Emergency Dispatch Response Analysis</p><small>Historical emergency dataset · 2007–2026</small></div></div><h2>Operational Summary</h2><div className="report-grid"><div><span>Total calls</span><strong>{formatNumber(k.total_calls)}</strong></div><div><span>Valid records</span><strong>{formatNumber(k.valid_records)}</strong></div><div><span>Excluded records</span><strong>{formatNumber(k.excluded_records)}</strong></div><div><span>Avg dispatch</span><strong>{formatMinutes(k.avg_dispatch)}</strong></div><div><span>Avg arrival</span><strong>{formatMinutes(k.avg_arrival)}</strong></div></div><h3>Automatic Findings</h3><ul><li>Most common category: <b>{data.dashboard.insights.most_common_category?.name || 'No records'}</b>.</li><li>Highest-volume location: <b>{data.dashboard.insights.top_location?.name || 'No records'}</b>.</li><li>Longest response category: <b>{data.dashboard.insights.longest_response_category?.name || 'No records'}</b>.</li><li>{formatNumber(data.dashboard.insights.valid_percentage,1)}% of records passed validation.</li></ul><h3>Category Analysis</h3><div className="table-scroll"><table><thead><tr><th>Category</th><th>Calls</th><th>Avg dispatch</th><th>Avg arrival</th><th>Avg response</th></tr></thead><tbody>{data.incidents.categories.map((row)=><tr key={row.name}><td>{row.name}</td><td>{formatNumber(row.count)}</td><td>{formatMinutes(row.dispatch)}</td><td>{formatMinutes(row.arrival)}</td><td>{formatMinutes(row.response)}</td></tr>)}</tbody></table></div></article></>)
}

function AuthScreen({ onAuth }) {
  const [mode,setMode] = useState('login')
  const [name,setName] = useState('')
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const response = await fetch(`${API}/auth/${mode}`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,password})})
      const text = await response.text()
      let data = {}
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        throw new Error(text.trim().startsWith('<')
          ? 'The API is unavailable. Check the deployment API route and try again.'
          : 'The server returned an invalid response.')
      }
      if (!response.ok) throw new Error(data.error || 'Authentication failed')
      localStorage.setItem('dispatch_admin',JSON.stringify(data.admin))
      localStorage.setItem('dispatch_token',data.token)
      onAuth(data.admin)
    } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  return <div className="auth-page"><section className="auth-brand"><div className="brand-mark"><Siren size={26}/></div><div><p>Emergency Operations</p><h1>Dispatch Response Analysis</h1><span>Historical incident and response performance platform</span></div></section><section className="auth-panel"><div className="auth-tabs"><button className={mode==='login'?'active':''} onClick={()=>setMode('login')}>Sign in</button><button className={mode==='signup'?'active':''} onClick={()=>setMode('signup')}>Create account</button></div><h2>{mode==='login'?'Administrator sign in':'Create administrator account'}</h2><p>{mode==='login'?'Use your registered account to open the dashboard.':'Set up local access for the operations team.'}</p><form onSubmit={submit}>{mode==='signup'&&<label>Full name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Operations Administrator"/></label>}<label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="admin@example.com"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={6} placeholder="Minimum 6 characters"/></label>{error&&<div className="auth-error">{error}</div>}<button className="auth-submit" disabled={busy}>{busy?'Please wait...':mode==='login'?'Sign in':'Create account'}</button></form></section></div>
}

function Shell({ admin, onLogout }) {
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState('')
  const [years,setYears] = useState([])
  const [locations,setLocations] = useState([])
  const [filters, setFilters] = useState({ preset:'all', month:'', year:'', start_date:'', end_date:'', incident_type:'', location:'', severity:'', validation_status:'' })

  useEffect(() => {
    getJSON('/metadata').then((data) => { setYears(data.years || []); setLocations(data.locations || []) }).catch(() => {})
  }, [])

  const [entryOpen,setEntryOpen] = useState(false)
  const nav = [
    ['/','Dashboard',LayoutDashboard], ['/incidents','Incident Records',Table2], ['/response','Response Time Analysis',Clock3],
    ['/incidents-analysis','Incident Analysis',Siren], ['/historical-database','Historical Database',Database], ['/historical-comparison','Historical Comparison',GitCompareArrows], ['/data-quality','Data Quality & Validation',ShieldCheck], ['/reports','Reports',FileBarChart]
  ]

  const title = nav.find(([path]) => path === location.pathname)?.[1] || 'Emergency Analytics'

  const filterProps = useMemo(() => Object.fromEntries(Object.entries(filters).filter(([,v]) => v)), [filters])

  const upload = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    const form = new FormData(); form.append('file', file)
    try {
      const response = await fetch(`${API}/upload`, { method: 'POST', body: form })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Upload failed')
      setNotice(data.message); setRefreshKey((v) => v + 1)
    } catch (reason) { setNotice(reason.message) }
  }

  const reset = () => setFilters({ preset:'all', month:'', year:'', start_date:'', end_date:'', incident_type:'', location:'', severity:'', validation_status:'' })

  return (
    <div className={`app-shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Siren size={21}/></div><div><strong>Emergency</strong><span>Dispatch Analysis</span></div></div>
        <button className="collapse-button" onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronRight size={16}/> : <ChevronLeft size={16}/>}</button>
        <nav>{nav.map(([path,label,Icon]) => <NavLink key={path} to={path} onClick={() => setMobileOpen(false)}><Icon size={19}/><span>{label}</span></NavLink>)}</nav>
        <div className="data-source"><span/> <div><b>Historical Dataset</b><small>Emergency records · 2007–2026</small></div></div>
      </aside>
      <main>
        <header className="topbar"><div className="topbar-title"><button className="mobile-menu" onClick={() => setMobileOpen(!mobileOpen)}><Menu size={20}/></button><div><p>Emergency Operations</p><h2>{title}</h2></div></div><div className="top-actions"><label className="upload-button"><Upload size={16}/><span>Upload CSV</span><input type="file" accept=".csv" onChange={upload}/></label><button className="icon-button" title="Refresh data" onClick={() => setRefreshKey((v) => v + 1)}><RefreshCw size={17}/></button><button className="icon-button notification" title="Notifications"><Bell size={17}/><span/></button><button className="profile profile-button" onClick={onLogout} title="Sign out"><div>{(admin?.name || 'Admin').slice(0,2).toUpperCase()}</div><span><b>{admin?.name || 'Administrator'}</b><small>Sign out</small></span></button></div></header>
        <section className="filterbar">
          <label><span>Date range</span><select value={filters.preset} onChange={(e)=>setFilters({...filters,preset:e.target.value,year:'',month:'',start_date:'',end_date:''})}><option value="all">All time</option><option value="previous_year">Previous year</option><option value="current_year">Current year</option><option value="last_5_years">Last 5 years</option><option value="year">Select year</option><option value="month_year">Month and year</option><option value="custom">Custom dates</option></select></label>
          {(filters.preset==='year'||filters.preset==='month_year')&&<label><span>Year</span><select value={filters.year} onChange={(e)=>setFilters({...filters,year:e.target.value})}><option value="">Choose year</option>{years.map(v=><option key={v.year} value={v.year}>{v.year}</option>)}</select></label>}
          {filters.preset==='month_year'&&<label><span>Month</span><select value={filters.month} onChange={(e)=>setFilters({...filters,month:e.target.value})}><option value="">Choose month</option>{['01','02','03','04','05','06','07','08','09','10','11','12'].map((v,i)=><option key={v} value={v}>{new Date(2026,i,1).toLocaleString('en',{month:'long'})}</option>)}</select></label>}
          {filters.preset==='custom'&&<><label><span>From</span><input type="date" value={filters.start_date} onChange={(e)=>setFilters({...filters,start_date:e.target.value})}/></label><label><span>To</span><input type="date" value={filters.end_date} onChange={(e)=>setFilters({...filters,end_date:e.target.value})}/></label></>}
          <label><span>Location</span><select value={filters.location} onChange={(e)=>setFilters({...filters,location:e.target.value})}><option value="">All locations</option>{locations.map(v=><option key={v.location} value={v.location}>{v.location}</option>)}</select></label>
          <label><span>Category</span><select value={filters.incident_type} onChange={(e)=>setFilters({...filters,incident_type:e.target.value})}><option value="">All categories</option>{['Medical','Fire','Accident','Crime','Other'].map(v=><option key={v}>{v}</option>)}</select></label>
          <label><span>Severity</span><select value={filters.severity} onChange={(e)=>setFilters({...filters,severity:e.target.value})}><option value="">All severity</option>{['Low','Medium','High','Critical'].map(v=><option key={v}>{v}</option>)}</select></label>
          <label><span>Status</span><select value={filters.validation_status} onChange={(e)=>setFilters({...filters,validation_status:e.target.value})}><option value="">All statuses</option>{['Valid','Missing Timestamp','Invalid Sequence','Duplicate Record','Incomplete Record','Excluded'].map(v=><option key={v}>{v}</option>)}</select></label>
          <button className="reset-button" onClick={reset}>Reset</button>
        </section>
        {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice('')}><X size={14}/></button></div>}
        <div className="content"><Routes><Route path="/" element={<><div className="dashboard-actions"><button className="primary-button" onClick={()=>setEntryOpen(true)}><Plus size={16}/> Add today's incident</button></div><Dashboard filters={filterProps} refreshKey={refreshKey}/></>}/><Route path="/incidents" element={<Incidents filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/response" element={<SimpleResponse filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/incidents-analysis" element={<IncidentAnalysis filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/live-map" element={<LiveIncidentMap filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/locations" element={<LocationAnalysis filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/historical-database" element={<HistoricalDatabase filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/historical-comparison" element={<HistoricalComparison refreshKey={refreshKey}/>}/><Route path="/data-quality" element={<DataQuality filters={filterProps} refreshKey={refreshKey}/>}/><Route path="/reports" element={<Reports filters={filterProps} refreshKey={refreshKey}/>}/></Routes></div>
      </main>
      <TodayIncidentModal open={entryOpen} onClose={()=>setEntryOpen(false)} onSaved={(message)=>{setNotice(message);setRefreshKey(v=>v+1)}}/>
    </div>
  )
}

export default function App() {
  const [admin,setAdmin] = useState(() => {
    try { return JSON.parse(localStorage.getItem('dispatch_admin')) } catch { return null }
  })

  const logout = async () => {
    const token = localStorage.getItem('dispatch_token')
    await fetch(`${API}/auth/logout`, { method:'POST', headers:{ Authorization:`Bearer ${token}` } }).catch(() => {})
    localStorage.removeItem('dispatch_admin'); localStorage.removeItem('dispatch_token'); setAdmin(null)
  }

  if (!admin) return <AuthScreen onAuth={setAdmin}/>
  return <BrowserRouter><Shell admin={admin} onLogout={logout}/></BrowserRouter>
}
