@sut:Gateway
Feature: Create license

  Scenario: feature flag enabled
    Given I have an HTTP "POST" "/license" request
    And service "FeatureFlags" returns response with status code 200
    And service "LicenseBackend" returns response with status code 200
    When I send the request
    Then the response status code should be 200
    And service "FeatureFlags" was called with HTTP "POST" "/feature-flags"
    And service "LicenseBackend" was called with HTTP "POST" "/licenses"

  Scenario: license returned with bodies
    Given I have an HTTP "POST" "/license" request with body
      """json
      { "productType": "VideoEditor" }
      """
    And service "LicenseBackend" returns 200 for "POST" "/licenses" with body
      """json
      { "id": 1 }
      """
    When I send the request
    Then the response status code should be 200
    And the response body should match
      """json
      { "id": 1, "isEnabled": true }
      """
    And service "LicenseBackend" was called with HTTP "POST" "/licenses"
      """json
      { "productType": "VideoEditor" }
      """
