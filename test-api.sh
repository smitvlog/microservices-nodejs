#!/bin/bash
# ============================================================
# TEST ALL MICROSERVICES — test-api.sh
# ============================================================
# Run this after starting the project: node start-all.js
# Usage: chmod +x test-api.sh && ./test-api.sh
# ============================================================

BASE_URL="http://localhost:3000"
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo ""
echo "════════════════════════════════════════════════"
echo "  🧪 MICROSERVICES API TEST SUITE"
echo "════════════════════════════════════════════════"

# ─────────────────────────────────────────
# STEP 1: Register a User
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 1: Register a new user${NC}"
REGISTER_RESPONSE=$(curl -s -X POST "$BASE_URL/users/register" \
  -H "Content-Type: application/json" \
  -d '{"name":"John Doe","email":"john@test.com","password":"password123"}')
echo "Response: $REGISTER_RESPONSE"

# ─────────────────────────────────────────
# STEP 2: Login and get JWT token
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 2: Login to get JWT token${NC}"
LOGIN_RESPONSE=$(curl -s -X POST "$BASE_URL/users/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"john@test.com","password":"password123"}')
echo "Response: $LOGIN_RESPONSE"

# Extract token from response
TOKEN=$(echo $LOGIN_RESPONSE | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('token',''))" 2>/dev/null)
if [ -z "$TOKEN" ]; then
  TOKEN=$(echo $LOGIN_RESPONSE | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
fi

echo -e "${GREEN}Token: ${TOKEN:0:50}...${NC}"

# ─────────────────────────────────────────
# STEP 3: Get Profile
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 3: Get user profile (protected route)${NC}"
curl -s -X GET "$BASE_URL/users/profile" \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool 2>/dev/null || \
curl -s -X GET "$BASE_URL/users/profile" -H "Authorization: Bearer $TOKEN"

# ─────────────────────────────────────────
# STEP 4: List Products (public - no auth needed)
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 4: List all products (public endpoint)${NC}"
curl -s -X GET "$BASE_URL/products" \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool 2>/dev/null || \
curl -s -X GET "$BASE_URL/products" -H "Authorization: Bearer $TOKEN"

# ─────────────────────────────────────────
# STEP 5: Add a new product
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 5: Create a new product${NC}"
PRODUCT_RESPONSE=$(curl -s -X POST "$BASE_URL/products" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"iPhone 15 Pro","description":"Apple A17 Pro chip, 48MP camera","price":134900,"stock":25,"category":"electronics"}')
echo "Response: $PRODUCT_RESPONSE"

# ─────────────────────────────────────────
# STEP 6: Create an Order (triggers full flow)
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 6: Create an order for product ID 1 (watch the event chain!)${NC}"
echo -e "${YELLOW}This triggers: Order → Event → Payment → Event → Notification${NC}"
ORDER_RESPONSE=$(curl -s -X POST "$BASE_URL/orders" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"productId":1,"quantity":1}')
echo "Response: $ORDER_RESPONSE"

ORDER_ID=$(echo $ORDER_RESPONSE | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('order',{}).get('id','1'))" 2>/dev/null || echo "1")

# ─────────────────────────────────────────
# STEP 7: Check Order Status
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 7: Check order status (wait 1s for async payment)${NC}"
sleep 1
curl -s -X GET "$BASE_URL/orders/$ORDER_ID" \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool 2>/dev/null || \
curl -s -X GET "$BASE_URL/orders/$ORDER_ID" -H "Authorization: Bearer $TOKEN"

# ─────────────────────────────────────────
# STEP 8: Check Payment Status
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 8: Check payment status for order${NC}"
curl -s -X GET "$BASE_URL/payments/order/$ORDER_ID" \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool 2>/dev/null || \
curl -s -X GET "$BASE_URL/payments/order/$ORDER_ID" -H "Authorization: Bearer $TOKEN"

# ─────────────────────────────────────────
# STEP 9: Test JWT without token (should fail)
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 9: Try protected route WITHOUT token (should get 401)${NC}"
curl -s -X GET "$BASE_URL/orders" | python3 -m json.tool 2>/dev/null || \
curl -s -X GET "$BASE_URL/orders"

# ─────────────────────────────────────────
# STEP 10: Health checks
# ─────────────────────────────────────────
echo ""
echo -e "${BLUE}STEP 10: Health checks for all services${NC}"
echo -e "${YELLOW}Gateway:${NC}"; curl -s "$BASE_URL/health"
echo ""
echo -e "${YELLOW}User Service:${NC}"; curl -s "http://localhost:3001/health"
echo ""
echo -e "${YELLOW}Product Service:${NC}"; curl -s "http://localhost:3002/health"
echo ""
echo -e "${YELLOW}Order Service:${NC}"; curl -s "http://localhost:3003/health"
echo ""
echo -e "${YELLOW}Payment Service:${NC}"; curl -s "http://localhost:3004/health"
echo ""
echo -e "${YELLOW}Notification Service:${NC}"; curl -s "http://localhost:3005/health"

echo ""
echo "════════════════════════════════════════════════"
echo -e "  ${GREEN}✅ TEST SUITE COMPLETE${NC}"
echo "════════════════════════════════════════════════"
echo ""
