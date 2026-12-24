---
name: multi-turn-ordering
version: 1.1.0
description: "Order a catalog item through conversation: find it, collect variables, confirm, submit. Use when a user wants to order something in chat, or to design that for Virtual Agent."
author: Happy Technologies LLC
tags: [catalog, multi-turn, ordering, virtual-agent, conversational, chatbot, natural-language, service-catalog]
platforms: [claude-code, claude-desktop, chatgpt, cursor, any]
tools:
  mcp:
    - SN-Catalog-Get-Categories
    - SN-Catalog-Search-Items
    - SN-Catalog-Get-Item
    - SN-Catalog-Submit
    - SN-Query-Table
    - SN-Update-Record
  rest:
    - /api/sn_sc/servicecatalog/items
    - /api/now/table/sc_cat_item
    - /api/now/table/sc_category
    - /api/now/table/item_option_new
    - /api/now/table/sc_req_item
    - /api/now/table/sys_cs_topic
  native:
    - Bash
complexity: advanced
estimated_time: 25-50 minutes
---

# Multi-Turn Catalog Ordering

## Overview

This skill guides a user from "I need a laptop" to a submitted request over several turns:

- Discovering catalog items and record producers
- Handling disambiguation when several items match
- Collecting variable values turn by turn
- Confirming and submitting the order
- Planning the same experience in Virtual Agent

**When to use:** When a user orders from the catalog in a chat rather than the portal, or when a form needs guided, step-by-step input.

## Prerequisites

- **Roles:** the ordering user must be able to see and order the item; `catalog_admin` to inspect its definition tables
- **Access:** Service Catalog
- **Knowledge:** catalog items, variables, and variable sets

## Procedure

### Step 1: Find the Item

```
Tool: SN-Catalog-Search-Items
Parameters:
  keyword: laptop
  limit: 5
```

`keyword` must appear as written in the name or short description, so search one distinctive word ("laptop", not "new laptop") and try synonyms when nothing matches. To browse instead:

```
Tool: SN-Catalog-Get-Categories
Parameters:
  query: active=true
  limit: 50
```

Then call `SN-Catalog-Search-Items` with `category` set to the chosen category `sys_id`.

### Step 2: Disambiguate

When several items match, show 3-5 of them with name and short description and let the user choose. Never pick for them. `item_type` is `catalog_item` or `record_producer`.

### Step 3: Read the Form

```
Tool: SN-Catalog-Get-Item
Parameters:
  sys_id: [item_sys_id]
```

The result has `variables` (name, label, `type_code`, mandatory, order, default, choices, reference table), `variable_sets`, `ui_policies`, and `client_scripts`.

- Variables from variable sets can be missing from `variables`. For each entry in `variable_sets`:
  ```
  Tool: SN-Query-Table
  Parameters:
    table_name: item_option_new
    query: variable_set=[variable_set_sys_id]^active=true^ORDERBYorder
    fields: name,question_text,type,mandatory,default_value,reference
  ```
- UI policies and client scripts run in the browser, not on submission through this tool. Apply the listed conditions yourself (for example, ask for a field only when its policy would show it).

### Step 4: Collect Values

Ask for mandatory fields first, in `order`; offer defaults; skip labels, breaks, and containers. Translate answers by `type_code` (`type` here is the same code on `item_option_new`):

| type_code | Field | Value to send |
|-----------|-------|---------------|
| 3, 5 | Multiple Choice, Select Box | The choice `value`, not its `text` |
| 7 | CheckBox | `true` or `false` |
| 8, 18 | Reference, Lookup Select Box | A reference takes a `sys_id`; resolve it on `reference_table`. For lookups use the looked-up value |
| 9 | Date | `YYYY-MM-DD` |
| 10 | Date/Time | `YYYY-MM-DD HH:MM:SS` |
| 21 | List Collector | Comma-separated `sys_id`s |
| 2, 6, 16 | Text | The text |

Resolve a person or record the user names:
```
Tool: SN-Query-Table
Parameters:
  table_name: sys_user
  query: nameLIKEJane Doe^active=true
  fields: sys_id,name,email,department
  limit: 5
```

### Step 5: Confirm

Show the item, price, quantity, who it is for, and every value. Submit only after an explicit yes.

### Step 6: Submit

```
Tool: SN-Catalog-Submit
Parameters:
  sys_id: [item_sys_id]
  variables: {"[variable_name]": "[value]"}
  quantity: 1
  requested_for: [user_sys_id]
```

- The order is placed immediately (no cart) and returns a request number. Each call creates its own request.
- `Mandatory Variables are required` means a mandatory value is missing; ask for it, including ones from variable sets, and submit again.
- The server may ignore `requested_for` and order for the authenticated user. When ordering for someone else, read `requested_for` on the request and its items and correct it with `SN-Update-Record` if needed.
- For a record producer, or any "could not be confirmed" result, the record may already exist. Check the target table first; never resubmit blindly.

### Step 7: Report Status

```
Tool: SN-Query-Table
Parameters:
  table_name: sc_req_item
  query: request.number=[request_number]
  fields: number,cat_item,stage,approval,state
```

## Virtual Agent

To offer this to employees inside ServiceNow chat or a connected channel, use Virtual Agent rather than building records by hand. Check what already exists:

```
Tool: SN-Query-Table
Parameters:
  table_name: sys_cs_topic
  query: nameLIKEcatalog
  fields: sys_id,name,active,published
  limit: 20
```

Author and publish topics in Virtual Agent Designer; a topic's flow is a design graph that is not practical to create through record writes. Set `make_item_non_conversational` on catalog items that should not be offered conversationally.

## Tool Usage

| Tool | When to Use |
|------|-------------|
| `SN-Catalog-Get-Categories` | Browse categories |
| `SN-Catalog-Search-Items` | Find items and record producers |
| `SN-Catalog-Get-Item` | Read the form before asking questions |
| `SN-Catalog-Submit` | Place the confirmed order |
| `SN-Query-Table` | Variable-set variables, reference lookups, order status |

## Best Practices

- **Keep conversations short:** combine related questions in one turn
- **Provide context at each turn:** remind the user what they are ordering and what is still needed
- **Handle backtracking:** let the user change an earlier answer before submitting
- **Collect mandatory variables first**
- **Confirm before submission**
- **Graceful fallbacks:** when search finds nothing, offer categories

## Troubleshooting

### Item Search Finds Nothing

**Cause:** The keyword phrase does not appear in the name or short description, or the item is inactive
**Solution:** Search a single word, try synonyms, or browse by category

### Submission Is Rejected

**Cause:** Missing mandatory variables, invalid values, or the user may not order the item
**Solution:** Compare the values with the form from `SN-Catalog-Get-Item` (and its variable sets), and check the item's user criteria

## Examples

### Example 1: Simple Hardware Order Conversation

```
Bot: "What would you like to order?"
User: "I need a new monitor"
Bot: "I found 2 monitors available:
      1. Standard Monitor (24" Dell) - $350
      2. Ultra-Wide Monitor (34" LG) - $750
      Which one would you like?"
User: "The ultra-wide"
Bot: "What is your desk location?"
User: "Building A, Floor 3, Desk 312"
Bot: "Do you need any mounting accessories? (desk mount, wall mount, or none)"
User: "Desk mount please"
Bot: "Order Summary:
      Ultra-Wide Monitor (34" LG) - $750
      Location: Building A, Floor 3, Desk 312
      Mounting: Desk mount
      Shall I submit this order?"
User: "Yes"
Bot: "Order submitted! Request REQ0045123 created. Expected delivery: 5-7 business days."
```

### Example 2: Software Request with Disambiguation

```
Bot: "What would you like to order?"
User: "I need Adobe"
Bot: "I found several Adobe products:
      1. Adobe Creative Cloud (Full Suite) - $55/mo
      2. Adobe Acrobat Pro - $15/mo
      3. Adobe Photoshop (Single App) - $22/mo
      Which one do you need?"
User: "Just Acrobat"
Bot: "How many licenses do you need?"
User: "3"
Bot: "Business justification for the licenses?"
User: "Legal team needs PDF editing for contract reviews"
Bot: "I'll submit this for approval since it's 3+ licenses. Confirm?
      Adobe Acrobat Pro x3 - $45/mo
      Justification: Legal team PDF editing for contract reviews"
User: "Confirm"
Bot: "Submitted! REQ0045124 is pending manager approval."
```

## Related Skills

- `catalog-item-generation` - Generate catalog items from descriptions
- `variable-management` - Advanced variable configuration
- `item-creation` - Standard catalog item setup
- `request-fulfillment` - Post-order fulfillment workflows
- `approval-workflows` - Approval routing for orders
- `playbook-generation` - Generate Virtual Agent playbooks
